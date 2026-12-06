/**
 * Queue for raw content (`/api/raw`). Raw fetches do not use the REST quota, so they run beside the
 * governor with limited concurrency (4), paced to at most one start per MIN_INTERVAL_MS so hydration
 * never floods our server or GitHub's raw host, and they back off on 429.
 */
import { apiFetch, toApiError, type RequestOptions } from '@/lib/api/http';

export const RAW_CONCURRENCY = 4;
/** ≤ 20 request starts per second, well under the server's per-IP limit. */
export const MIN_INTERVAL_MS = 50;
const BACKOFF_BASE_MS = 30_000;
const BACKOFF_MAX_MS = 5 * 60_000;
const MAX_ATTEMPTS = 3;

interface RawTask {
  url: string;
  attempts: number;
  resolve: (text: string) => void;
  reject: (error: unknown) => void;
}

export interface RawQueueOptions {
  concurrency?: number;
  minIntervalMs?: number;
  fetch?: (path: string, options: RequestOptions) => Promise<Response>;
  now?: () => number;
}

export class RawQueue {
  readonly #concurrency: number;
  readonly #minIntervalMs: number;
  #lastStart = Number.NEGATIVE_INFINITY;
  readonly #fetch: (path: string, options: RequestOptions) => Promise<Response>;
  readonly #now: () => number;
  #queue: RawTask[] = [];
  #active = 0;
  #pausedUntil = 0;
  #strikes = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: RawQueueOptions = {}) {
    this.#concurrency = options.concurrency ?? RAW_CONCURRENCY;
    this.#minIntervalMs = options.minIntervalMs ?? MIN_INTERVAL_MS;
    this.#fetch = options.fetch ?? apiFetch;
    this.#now = options.now ?? Date.now;
  }

  /** `urgent` (a file the user is opening) jumps ahead of background hydration. */
  fetchText(url: string, urgent = false): Promise<string> {
    return new Promise((resolve, reject) => {
      const task: RawTask = { url, attempts: 0, resolve, reject };
      if (urgent) this.#queue.unshift(task);
      else this.#queue.push(task);
      this.#drain();
    });
  }

  get pending(): number {
    return this.#queue.length + this.#active;
  }

  #drain(): void {
    if (this.#queue.length === 0 || this.#active >= this.#concurrency) return;
    const now = this.#now();
    const wait = Math.max(this.#pausedUntil - now, this.#lastStart + this.#minIntervalMs - now);
    if (wait > 0) {
      if (this.#timer === null) {
        this.#timer = setTimeout(() => {
          this.#timer = null;
          this.#drain();
        }, wait);
      }
      return;
    }
    const task = this.#queue.shift();
    if (!task) return;
    this.#lastStart = now;
    void this.#run(task);
    this.#drain();
  }

  async #run(task: RawTask): Promise<void> {
    this.#active += 1;
    try {
      const response = await this.#fetch(`/api/raw?url=${encodeURIComponent(task.url)}`, {
        headers: { Accept: 'text/plain' },
      });
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('retry-after'));
        const backoff = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** this.#strikes);
        this.#strikes += 1;
        this.#pausedUntil =
          this.#now() + Math.max(Number.isFinite(retryAfter) ? retryAfter * 1000 : 0, backoff);
        task.attempts += 1;
        if (task.attempts >= MAX_ATTEMPTS) task.reject(await toApiError(response));
        else this.#queue.unshift(task);
        return;
      }
      if (!response.ok) {
        task.reject(await toApiError(response));
        return;
      }
      this.#strikes = 0;
      task.resolve(await response.text());
    } catch (error) {
      task.reject(error);
    } finally {
      this.#active -= 1;
      this.#drain();
    }
  }
}
