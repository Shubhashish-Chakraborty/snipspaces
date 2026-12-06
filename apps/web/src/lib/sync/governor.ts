/**
 * Rate-limit governor: the single serial queue for every GitHub REST call (spec section 7).
 *
 * - One request at a time, ordered by priority (P0 user action, P1 visible/open gist, P2 background).
 * - Reads x-ratelimit-* and retry-after from every response and keeps a live snapshot.
 * - Below LOW_WATERMARK remaining, background (P2) work waits for the reset; user work continues.
 * - Primary limit hit (403/429 with remaining 0): everything waits until the reset time.
 * - Secondary limit (403/429 with retry-after or the secondary-limit message): everything pauses for
 *   max(retry-after, 60 s × 2^strikes), then retries. Retries are capped; then the caller gets a
 *   RateLimitError to surface.
 * - Writes are at least MIN_WRITE_GAP_MS apart.
 * - Never polls, never retries a normal error (404, 422...) — those go back to the caller.
 *
 * This module and the sync engine are the only global mutable singletons (CLAUDE.md).
 */
import { apiFetch, type RequestOptions } from '@/lib/api/http';

export const PRIORITY = { USER: 0, VISIBLE: 1, BACKGROUND: 2 } as const;
export type Priority = (typeof PRIORITY)[keyof typeof PRIORITY];

export const LOW_WATERMARK = 200;
export const MIN_WRITE_GAP_MS = 1000;
export const SECONDARY_BASE_MS = 60_000;
export const MAX_ATTEMPTS = 3;

export type GovernorState = 'ok' | 'low' | 'exhausted' | 'secondary';

export interface RateSnapshot {
  limit: number | null;
  remaining: number | null;
  /** When the primary window resets, ms since epoch. */
  resetAt: number | null;
  /** While set and in the future, no request is sent. */
  pausedUntil: number | null;
  state: GovernorState;
  /** Requests waiting in the queue (including the running one). */
  pending: number;
}

export class RateLimitError extends Error {
  override name = 'RateLimitError';
  readonly retryAt: number | null;
  constructor(message: string, retryAt: number | null) {
    super(message);
    this.retryAt = retryAt;
  }
}

export type FetchLike = (path: string, options: RequestOptions) => Promise<Response>;

export interface GovernorOptions {
  fetch?: FetchLike;
  now?: () => number;
  onSnapshot?: (snapshot: RateSnapshot) => void;
}

export interface RequestSpec extends RequestOptions {
  priority: Priority;
}

interface Task {
  path: string;
  options: RequestOptions;
  priority: Priority;
  write: boolean;
  attempts: number;
  seq: number;
  resolve: (response: Response) => void;
  reject: (error: unknown) => void;
}

type Verdict = { kind: 'ok' } | { kind: 'exhausted' | 'secondary'; until: number };

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Request cancelled', 'AbortError');
}

function headerNumber(response: Response, name: string): number | null {
  const raw = response.headers.get(name);
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export class RateLimitGovernor {
  readonly #fetch: FetchLike;
  readonly #now: () => number;
  readonly #onSnapshot: ((snapshot: RateSnapshot) => void) | undefined;
  #queue: Task[] = [];
  #running = false;
  #inFlight = false;
  #seq = 0;
  #lastWriteAt = Number.NEGATIVE_INFINITY;
  #secondaryStrikes = 0;
  #wake: (() => void) | null = null;
  #snapshot: RateSnapshot = {
    limit: null,
    remaining: null,
    resetAt: null,
    pausedUntil: null,
    state: 'ok',
    pending: 0,
  };

  constructor(options: GovernorOptions = {}) {
    this.#fetch = options.fetch ?? apiFetch;
    this.#now = options.now ?? Date.now;
    this.#onSnapshot = options.onSnapshot;
  }

  get snapshot(): RateSnapshot {
    return this.#snapshot;
  }

  /** Queue a request. Resolves with the response (any status except rate-limit signals). */
  request(path: string, spec: RequestSpec): Promise<Response> {
    const { priority, ...options } = spec;
    const method = options.method ?? 'GET';
    return new Promise<Response>((resolve, reject) => {
      const task: Task = {
        path,
        options,
        priority,
        write: method !== 'GET',
        attempts: 0,
        seq: this.#seq++,
        resolve,
        reject,
      };
      if (options.signal) {
        if (options.signal.aborted) {
          reject(abortReason(options.signal));
          return;
        }
        options.signal.addEventListener(
          'abort',
          () => {
            const index = this.#queue.indexOf(task);
            if (index !== -1) {
              this.#queue.splice(index, 1);
              if (options.signal) reject(abortReason(options.signal));
              this.#publish();
            }
          },
          { once: true },
        );
      }
      this.#queue.push(task);
      this.#publish();
      this.#wake?.();
      void this.#pump();
    });
  }

  #isLow(now: number): boolean {
    const { remaining, resetAt } = this.#snapshot;
    return remaining !== null && remaining < LOW_WATERMARK && resetAt !== null && resetAt > now;
  }

  #pick(now: number): Task | undefined {
    const low = this.#isLow(now);
    let best: Task | undefined;
    for (const task of this.#queue) {
      if (low && task.priority === PRIORITY.BACKGROUND) continue;
      if (
        !best ||
        task.priority < best.priority ||
        (task.priority === best.priority && task.seq < best.seq)
      ) {
        best = task;
      }
    }
    return best;
  }

  /** Sleeps until `until`, or until a new request arrives (so priorities are re-evaluated). */
  #waitUntil(until: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#wake = null;
        resolve();
      };
      const timer = setTimeout(done, Math.max(0, until - this.#now()));
      this.#wake = done;
    });
  }

  async #pump(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      while (this.#queue.length > 0) {
        const now = this.#now();
        const { pausedUntil } = this.#snapshot;
        if (pausedUntil !== null && pausedUntil > now) {
          await this.#waitUntil(pausedUntil);
          continue;
        }
        if (pausedUntil !== null)
          this.#setSnapshot({ pausedUntil: null, state: this.#isLow(now) ? 'low' : 'ok' });

        const task = this.#pick(now);
        if (!task) {
          // Only background work is queued and quota is low: wait for the reset (or a new request).
          await this.#waitUntil(this.#snapshot.resetAt ?? now + SECONDARY_BASE_MS);
          continue;
        }
        if (task.write) {
          const readyAt = this.#lastWriteAt + MIN_WRITE_GAP_MS;
          if (readyAt > now) {
            await this.#waitUntil(readyAt);
            continue;
          }
        }

        this.#queue.splice(this.#queue.indexOf(task), 1);
        let response: Response;
        this.#inFlight = true;
        this.#publish();
        try {
          response = await this.#fetch(task.path, task.options);
        } catch (error) {
          task.reject(error);
          continue;
        } finally {
          this.#inFlight = false;
          if (task.write) this.#lastWriteAt = this.#now();
        }

        this.#readHeaders(response);
        const verdict = await this.#classify(response);
        if (verdict.kind === 'ok') {
          this.#secondaryStrikes = 0;
          task.resolve(response);
        } else {
          task.attempts += 1;
          this.#setSnapshot({ pausedUntil: verdict.until, state: verdict.kind });
          if (task.attempts >= MAX_ATTEMPTS) {
            task.reject(
              new RateLimitError(
                verdict.kind === 'exhausted'
                  ? 'GitHub API quota is used up. SnipSpaces will continue when it resets.'
                  : 'GitHub asked SnipSpaces to slow down. Try again in a few minutes.',
                verdict.until,
              ),
            );
          } else {
            this.#queue.unshift(task); // retry first once the pause is over
          }
        }
        this.#publish();
      }
    } finally {
      this.#running = false;
      this.#publish();
    }
  }

  #readHeaders(response: Response): void {
    const limit = headerNumber(response, 'x-ratelimit-limit');
    const remaining = headerNumber(response, 'x-ratelimit-remaining');
    const reset = headerNumber(response, 'x-ratelimit-reset');
    if (limit === null && remaining === null && reset === null) return;
    const next: Partial<RateSnapshot> = {};
    if (limit !== null) next.limit = limit;
    if (remaining !== null) next.remaining = remaining;
    if (reset !== null) next.resetAt = reset * 1000;
    this.#setSnapshot(next);
    if (this.#snapshot.state === 'ok' || this.#snapshot.state === 'low') {
      this.#setSnapshot({ state: this.#isLow(this.#now()) ? 'low' : 'ok' });
    }
  }

  async #classify(response: Response): Promise<Verdict> {
    if (response.status !== 403 && response.status !== 429) return { kind: 'ok' };
    const now = this.#now();
    const retryAfter = headerNumber(response, 'retry-after');
    const remaining = headerNumber(response, 'x-ratelimit-remaining');
    const reset = headerNumber(response, 'x-ratelimit-reset');

    if (remaining === 0) {
      const until = Math.max(
        reset !== null ? reset * 1000 : now + SECONDARY_BASE_MS,
        retryAfter !== null ? now + retryAfter * 1000 : 0,
      );
      return { kind: 'exhausted', until };
    }

    let secondary = retryAfter !== null || response.status === 429;
    if (!secondary) {
      const text = await response
        .clone()
        .text()
        .catch(() => '');
      secondary = /secondary rate limit/i.test(text);
    }
    if (!secondary) return { kind: 'ok' }; // a normal 403 (e.g. forbidden gist): caller handles it

    // Our own server's flood limiter answers 429 without GitHub's rate-limit headers: just obey
    // its retry-after. For GitHub: obey retry-after, but wait at least a minute and back off
    // exponentially on repeated signals.
    const fromGitHub = response.headers.has('x-ratelimit-limit') || retryAfter === null;
    if (!fromGitHub) return { kind: 'secondary', until: now + retryAfter * 1000 };
    const backoff = SECONDARY_BASE_MS * 2 ** this.#secondaryStrikes;
    this.#secondaryStrikes += 1;
    return { kind: 'secondary', until: now + Math.max((retryAfter ?? 0) * 1000, backoff) };
  }

  #setSnapshot(partial: Partial<RateSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...partial };
  }

  #publish(): void {
    this.#setSnapshot({ pending: this.#queue.length + (this.#inFlight ? 1 : 0) });
    this.#onSnapshot?.(this.#snapshot);
  }
}
