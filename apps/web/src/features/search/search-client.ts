/** The panel's side of the search worker. A pattern that takes too long restarts the worker. */
import type { SearchOptions } from '@/lib/search/search-core';
import type { SearchReply, SearchRequest } from './protocol';

const TIMEOUT_MS = 5000;

export type SearchOutcome = Extract<SearchReply, { type: 'result' }>;

export class SearchClient {
  #worker: Worker | null = null;
  #nextId = 0;
  #pending: {
    id: number;
    resolve: (outcome: SearchOutcome) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  #start(): Worker {
    const worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<SearchReply>) => {
      const reply = event.data;
      const pending = this.#pending;
      if (pending?.id !== reply.id) return; // an older query: its answer is no longer wanted
      this.#pending = null;
      clearTimeout(pending.timer);
      if (reply.type === 'result') pending.resolve(reply);
      else pending.reject(new Error(reply.message));
    };
    worker.onerror = () => {
      this.#pending?.reject(new Error('Search stopped unexpectedly. Try again.'));
      this.dispose();
    };
    return worker;
  }

  #post(request: SearchRequest): void {
    this.#worker ??= this.#start();
    this.#worker.postMessage(request);
  }

  /** Only the newest query is answered; earlier promises are left pending and dropped. */
  search(options: SearchOptions): Promise<SearchOutcome> {
    if (this.#pending) clearTimeout(this.#pending.timer);
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.dispose(); // the only way to stop a runaway regular expression
        reject(new Error('This pattern takes too long to search. Simplify it and try again.'));
      }, TIMEOUT_MS);
      this.#pending = { id, resolve, reject, timer };
      this.#post({ type: 'search', id, options });
    });
  }

  /** The files changed: reload them before the next search. */
  invalidate(): void {
    if (this.#worker) this.#post({ type: 'invalidate' });
  }

  dispose(): void {
    if (this.#pending) clearTimeout(this.#pending.timer);
    this.#pending = null;
    this.#worker?.terminate();
    this.#worker = null;
  }
}
