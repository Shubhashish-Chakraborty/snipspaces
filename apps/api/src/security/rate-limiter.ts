/**
 * In-memory token-bucket limiter. Protects this server from floods; it has nothing to do with
 * GitHub's quota (that is the client governor's job). Single instance by design (ARCHITECTURE.md).
 */

export interface TokenBucketOptions {
  /** Maximum burst. */
  capacity: number;
  /** Tokens added per second. */
  refillPerSecond: number;
  /** Upper bound on tracked keys; idle buckets are evicted first. */
  maxKeys?: number;
  now?: () => number;
}

export interface TakeResult {
  allowed: boolean;
  /** Seconds until one token is available (0 when allowed). */
  retryAfterSeconds: number;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

export class TokenBucketLimiter {
  readonly #capacity: number;
  readonly #refillPerMs: number;
  readonly #maxKeys: number;
  readonly #now: () => number;
  readonly #buckets = new Map<string, Bucket>();

  constructor(options: TokenBucketOptions) {
    this.#capacity = options.capacity;
    this.#refillPerMs = options.refillPerSecond / 1000;
    this.#maxKeys = options.maxKeys ?? 10_000;
    this.#now = options.now ?? Date.now;
  }

  take(key: string, cost = 1): TakeResult {
    const now = this.#now();
    const existing = this.#buckets.get(key);
    const bucket: Bucket = existing
      ? {
          tokens: Math.min(
            this.#capacity,
            existing.tokens + (now - existing.updatedAt) * this.#refillPerMs,
          ),
          updatedAt: now,
        }
      : { tokens: this.#capacity, updatedAt: now };

    // Re-insert so Map order tracks recency (oldest first) for eviction.
    this.#buckets.delete(key);
    this.#buckets.set(key, bucket);
    this.#evict();

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      return { allowed: true, retryAfterSeconds: 0 };
    }
    const missing = cost - bucket.tokens;
    return { allowed: false, retryAfterSeconds: Math.ceil(missing / this.#refillPerMs / 1000) };
  }

  get size(): number {
    return this.#buckets.size;
  }

  #evict(): void {
    while (this.#buckets.size > this.#maxKeys) {
      const oldest = this.#buckets.keys().next();
      if (oldest.done) return;
      this.#buckets.delete(oldest.value);
    }
  }
}
