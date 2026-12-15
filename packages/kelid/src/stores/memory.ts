import type { KelidStore } from '../store.js';

export interface MemoryStoreOptions {
  /** Clock in milliseconds (tests). Default `Date.now`. */
  readonly clock?: () => number;
  /**
   * Most keys held at once; beyond it the least recently written key is evicted (every write
   * moves its key to the back, like the PHP store), so keys that are still being updated stay.
   * Default 100 000.
   */
  readonly maxKeys?: number;
}

type Entry =
  | { kind: 'value'; value: string; expiresAt: number }
  | { kind: 'counter'; value: number; expiresAt: number }
  | { kind: 'window'; events: number[]; expiresAt: number }
  | { kind: 'set'; members: Set<string>; expiresAt: number };

/**
 * In-memory store for tests, development and single-process deployments.
 *
 * NOT for several instances: every process would have its own challenges, so a challenge issued
 * by one instance could not be verified by another, and rate limits would multiply. Use
 * `redisStore` there. Every method runs to completion synchronously, so it is atomic within the
 * process.
 */
export function memoryStore(
  options: MemoryStoreOptions = {},
): KelidStore & { readonly size: number } {
  const clock = options.clock ?? Date.now;
  const maxKeys = options.maxKeys ?? 100_000;
  const entries = new Map<string, Entry>();
  let operations = 0;

  const live = (key: string): Entry | undefined => {
    const entry = entries.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt <= clock()) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  };

  /**
   * Every write goes through here: the key moves to the back of the map (Map keeps insertion
   * order), so the head is always the least recently written key and the cap evicts from there in
   * O(1).
   */
  const put = (key: string, entry: Entry): void => {
    entries.delete(key);
    entries.set(key, entry);
    while (entries.size > maxKeys) {
      const oldest = entries.keys().next();
      if (oldest.done === true) break;
      entries.delete(oldest.value);
    }
  };

  /**
   * Amortised sweep of expired entries so abandoned keys do not pile up: a full pass every
   * max(1024, size) operations, so the cost per operation stays constant however large the map is.
   */
  const housekeeping = (): void => {
    operations += 1;
    if (operations < Math.max(1024, entries.size)) return;
    operations = 0;
    const now = clock();
    for (const [key, entry] of entries) if (entry.expiresAt <= now) entries.delete(key);
  };

  const store: KelidStore & { readonly size: number } = {
    get size() {
      return entries.size;
    },
    set(key, value, ttlSeconds, opts) {
      housekeeping();
      if (opts?.nx === true && live(key) !== undefined) return Promise.resolve(false);
      put(key, { kind: 'value', value, expiresAt: clock() + ttlSeconds * 1000 });
      return Promise.resolve(true);
    },
    get(key) {
      const entry = live(key);
      return Promise.resolve(
        entry?.kind === 'value'
          ? entry.value
          : entry?.kind === 'counter'
            ? String(entry.value)
            : null,
      );
    },
    getDel(key) {
      const entry = live(key);
      entries.delete(key);
      return Promise.resolve(entry?.kind === 'value' ? entry.value : null);
    },
    del(...keys) {
      let removed = 0;
      for (const key of keys) {
        if (live(key) !== undefined) removed += 1;
        entries.delete(key);
      }
      return Promise.resolve(removed);
    },
    incr(key, ttlSeconds) {
      housekeeping();
      const entry = live(key);
      if (entry?.kind === 'counter') {
        entry.value += 1;
        put(key, entry);
        return Promise.resolve(entry.value);
      }
      put(key, { kind: 'counter', value: 1, expiresAt: clock() + ttlSeconds * 1000 });
      return Promise.resolve(1);
    },
    windowHit(key, nowMs, windowMs, limit) {
      housekeeping();
      let entry = live(key);
      if (entry?.kind !== 'window') {
        entry = { kind: 'window', events: [], expiresAt: nowMs + windowMs };
      }
      const events = entry.events.filter((at) => at > nowMs - windowMs);
      entry.events = events;
      put(key, entry);
      if (events.length >= limit) {
        const oldest = events[0] ?? nowMs;
        return Promise.resolve({
          allowed: false,
          count: events.length,
          retryAfterMs: Math.max(1, oldest + windowMs - nowMs),
        });
      }
      events.push(nowMs);
      entry.expiresAt = nowMs + windowMs;
      return Promise.resolve({ allowed: true, count: events.length, retryAfterMs: 0 });
    },
    windowAdd(key, nowMs, retainMs, maxEntries) {
      housekeeping();
      let entry = live(key);
      if (entry?.kind !== 'window') {
        entry = { kind: 'window', events: [], expiresAt: nowMs + retainMs };
      }
      entry.events.push(nowMs);
      entry.events = entry.events
        .sort((a, b) => a - b)
        .filter((at) => at > nowMs - retainMs)
        .slice(-maxEntries);
      entry.expiresAt = nowMs + retainMs;
      put(key, entry);
      return Promise.resolve();
    },
    windowCount(key, sinceMs) {
      const entry = live(key);
      if (entry?.kind !== 'window') return Promise.resolve(0);
      return Promise.resolve(entry.events.filter((at) => at >= sinceMs).length);
    },
    distinctAdd(key, member, ttlSeconds, cap) {
      housekeeping();
      let entry = live(key);
      if (entry?.kind !== 'set') {
        entry = { kind: 'set', members: new Set(), expiresAt: 0 };
      }
      if (entry.members.has(member) || entry.members.size < cap) entry.members.add(member);
      entry.expiresAt = clock() + ttlSeconds * 1000;
      put(key, entry);
      return Promise.resolve(entry.members.size);
    },
    distinctCount(key) {
      const entry = live(key);
      return Promise.resolve(entry?.kind === 'set' ? entry.members.size : 0);
    },
    distinctHas(key, member) {
      const entry = live(key);
      return Promise.resolve(entry?.kind === 'set' && entry.members.has(member));
    },
  };
  return store;
}
