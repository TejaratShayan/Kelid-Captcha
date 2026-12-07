/**
 * Where Kelid keeps server-side state: pending challenges (the answer never leaves the server),
 * rate-limit windows, risk counters and clearances. Every method must be atomic on its own.
 * Two implementations ship with the package: `memoryStore()` (one process) and
 * `redisStore(client)` (Redis / Valkey, shared by many instances).
 *
 * Keys are plain strings and are namespaced by the caller (`kelid:...`); values are strings.
 */
export interface KelidStore {
  /** Stores `value` for `ttlSeconds`. With `nx` only when the key is absent; returns whether it was stored. */
  set(key: string, value: string, ttlSeconds: number, options?: { nx?: boolean }): Promise<boolean>;
  get(key: string): Promise<string | null>;
  /**
   * Atomic read-and-delete. This is what makes a challenge single use: of any number of
   * concurrent callers exactly one receives the value.
   */
  getDel(key: string): Promise<string | null>;
  /** Deletes keys; returns how many existed. */
  del(...keys: string[]): Promise<number>;
  /**
   * Atomic counter: increments (creating it at 1) and, when it is created, expires it after
   * `ttlSeconds`. Returns the new value.
   */
  incr(key: string, ttlSeconds: number): Promise<number>;
  /**
   * Sliding-window log. Adds an event at `nowMs` unless the window already holds `limit` events
   * (events older than `windowMs` are dropped first). Atomic: concurrent callers can never
   * exceed `limit`. `retryAfterMs` is how long until the oldest event leaves the window.
   */
  windowHit(
    key: string,
    nowMs: number,
    windowMs: number,
    limit: number,
  ): Promise<{ allowed: boolean; count: number; retryAfterMs: number }>;
  /** Records an event unconditionally, keeps at most `maxEntries` and `retainMs` of history. */
  windowAdd(key: string, nowMs: number, retainMs: number, maxEntries: number): Promise<void>;
  /** Events recorded at or after `sinceMs`. */
  windowCount(key: string, sinceMs: number): Promise<number>;
  /**
   * Adds `member` to a bounded set that expires `ttlSeconds` after the last add; returns the
   * number of distinct members (the set stops growing at `cap`).
   */
  distinctAdd(key: string, member: string, ttlSeconds: number, cap: number): Promise<number>;
  /** Size of a distinct set. */
  distinctCount(key: string): Promise<number>;
  /** Is `member` in the distinct set? */
  distinctHas(key: string, member: string): Promise<boolean>;
}
