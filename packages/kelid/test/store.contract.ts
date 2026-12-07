import { describe, expect, it } from 'vitest';
import type { KelidStore } from '../src/store.js';

/** The behaviour every store must have; run against each implementation. */
export function storeContract(
  name: string,
  make: () => Promise<{ store: KelidStore; close?: () => Promise<void> }>,
) {
  describe(`${name} store`, () => {
    const unique = () => `t${Math.random().toString(36).slice(2)}`;

    it('sets, gets, deletes and honours NX', async () => {
      const { store, close } = await make();
      const key = unique();
      expect(await store.get(key)).toBeNull();
      expect(await store.set(key, 'a', 60, { nx: true })).toBe(true);
      expect(await store.set(key, 'b', 60, { nx: true })).toBe(false);
      expect(await store.get(key)).toBe('a');
      expect(await store.set(key, 'c', 60)).toBe(true);
      expect(await store.del(key, unique())).toBe(1);
      expect(await store.get(key)).toBeNull();
      await close?.();
    });

    it('getDel is atomic: of many parallel callers exactly one gets the value', async () => {
      const { store, close } = await make();
      const key = unique();
      await store.set(key, 'secret', 60);
      const results = await Promise.all(Array.from({ length: 30 }, () => store.getDel(key)));
      expect(results.filter((value) => value === 'secret')).toHaveLength(1);
      expect(results.filter((value) => value === null)).toHaveLength(29);
      await close?.();
    });

    it('counts atomically under concurrency', async () => {
      const { store, close } = await make();
      const key = unique();
      const values = await Promise.all(Array.from({ length: 40 }, () => store.incr(key, 60)));
      expect([...values].sort((a, b) => a - b)).toEqual(
        Array.from({ length: 40 }, (_, i) => i + 1),
      );
      expect(await store.get(key)).toBe('40');
      await close?.();
    });

    it('sliding window never lets concurrent callers exceed the limit', async () => {
      const { store, close } = await make();
      const key = unique();
      const now = Date.now();
      const results = await Promise.all(
        Array.from({ length: 30 }, () => store.windowHit(key, now, 60_000, 10)),
      );
      expect(results.filter((r) => r.allowed)).toHaveLength(10);
      const denied = results.find((r) => !r.allowed);
      expect(denied?.retryAfterMs).toBeGreaterThan(0);
      expect(denied?.retryAfterMs).toBeLessThanOrEqual(60_000);
      // After the window passes the oldest events leave and callers are allowed again.
      expect((await store.windowHit(key, now + 61_000, 60_000, 10)).allowed).toBe(true);
      await close?.();
    });

    it('window log: adds, counts since a time, caps entries', async () => {
      const { store, close } = await make();
      const key = unique();
      const now = Date.now();
      for (let i = 0; i < 6; i += 1) await store.windowAdd(key, now - i * 1000, 3_600_000, 5);
      expect(await store.windowCount(key, now - 10_000)).toBe(5);
      expect(await store.windowCount(key, now - 1500)).toBe(2);
      expect(await store.windowCount(unique(), 0)).toBe(0);
      await close?.();
    });

    it('distinct sets count members, stop at the cap and answer membership', async () => {
      const { store, close } = await make();
      const key = unique();
      expect(await store.distinctAdd(key, 'a', 60, 3)).toBe(1);
      expect(await store.distinctAdd(key, 'a', 60, 3)).toBe(1);
      expect(await store.distinctAdd(key, 'b', 60, 3)).toBe(2);
      expect(await store.distinctAdd(key, 'c', 60, 3)).toBe(3);
      expect(await store.distinctAdd(key, 'd', 60, 3)).toBe(3);
      expect(await store.distinctCount(key)).toBe(3);
      expect(await store.distinctHas(key, 'c')).toBe(true);
      expect(await store.distinctHas(key, 'd')).toBe(false);
      expect(await store.distinctCount(unique())).toBe(0);
      await close?.();
    });
  });
}
