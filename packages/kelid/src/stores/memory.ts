import type { KelidStore } from '../store.js';

export interface MemoryStoreOptions {
  /** Clock in milliseconds (tests). Default `Date.now`. */
  readonly clock?: () => number;
  /** Most keys held at once; the oldest expiry is evicted beyond it. Default 100 000. */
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

  /** Occasional sweep so abandoned keys do not pile up, plus the hard cap. */
  const housekeeping = (): void => {
    operations += 1;
    if (operations % 256 !== 0 && entries.size <= maxKeys) return;
    const now = clock();
    for (const [key, entry] of entries) if (entry.expiresAt <= now) entries.delete(key);
    while (entries.size > maxKeys) {
      const oldest = entries.keys().next();
      if (oldest.done === true) break;
      entries.delete(oldest.value);
    }
  };

  const store: KelidStore & { readonly size: number } = {
    get size() {
      return entries.size;
    },
    set(key, value, ttlSeconds, opts) {
      housekeeping();
      if (opts?.nx === true && live(key) !== undefined) return Promise.resolve(false);
      entries.set(key, { kind: 'value', value, expiresAt: clock() + ttlSeconds * 1000 });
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
        return Promise.resolve(entry.value);
      }
      entries.set(key, { kind: 'counter', value: 1, expiresAt: clock() + ttlSeconds * 1000 });
      return Promise.resolve(1);
    },
    windowHit(key, nowMs, windowMs, limit) {
      housekeeping();
      let entry = live(key);
      if (entry?.kind !== 'window') {
        entry = { kind: 'window', events: [], expiresAt: nowMs + windowMs };
        entries.set(key, entry);
      }
      const events = entry.events.filter((at) => at > nowMs - windowMs);
      entry.events = events;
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
        entries.set(key, entry);
      }
      entry.events.push(nowMs);
      entry.events = entry.events
        .sort((a, b) => a - b)
        .filter((at) => at > nowMs - retainMs)
        .slice(-maxEntries);
      entry.expiresAt = nowMs + retainMs;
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
        entries.set(key, entry);
      }
      if (entry.members.has(member) || entry.members.size < cap) entry.members.add(member);
      entry.expiresAt = clock() + ttlSeconds * 1000;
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
