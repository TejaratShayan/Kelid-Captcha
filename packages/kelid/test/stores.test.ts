import { describe, expect, it } from 'vitest';
import { memoryStore, redisStore } from '../src/index.js';
import { storeContract } from './store.contract.js';

storeContract('memory', async () => ({ store: memoryStore() }));

describe('memory store', () => {
  it('expires values and counters after their ttl', async () => {
    let now = 1_000_000;
    const store = memoryStore({ clock: () => now });
    await store.set('k', 'v', 10);
    await store.incr('c', 10);
    now += 9_000;
    expect(await store.get('k')).toBe('v');
    now += 2_000;
    expect(await store.get('k')).toBeNull();
    expect(await store.incr('c', 10)).toBe(1);
  });

  it('is bounded by maxKeys', async () => {
    const store = memoryStore({ maxKeys: 50 });
    for (let i = 0; i < 400; i += 1) await store.set(`k${i}`, 'v', 600);
    expect(store.size).toBeLessThanOrEqual(300);
  });

  it('never holds more than maxKeys and keeps a hot key while cold keys come and go', async () => {
    const store = memoryStore({ maxKeys: 100 });
    for (let i = 0; i < 1_000; i += 1) {
      await store.incr('risk:fail:hot', 600);
      await store.windowHit('rl:hot', Date.now(), 60_000, 1_000_000);
      await store.set(`cold${i}`, 'v', 600);
      expect(store.size).toBeLessThanOrEqual(100);
    }
    expect(store.size).toBe(100);
    expect(await store.get('risk:fail:hot')).toBe('1000');
    expect((await store.windowCount('rl:hot', 0)) > 0).toBe(true);
    // The oldest written cold keys went, the newest stayed.
    expect(await store.get('cold0')).toBeNull();
    expect(await store.get('cold999')).toBe('v');
  });

  it('sweeps expired entries without a full scan on every write', async () => {
    let now = 1_000_000;
    const store = memoryStore({ clock: () => now, maxKeys: 10_000 });
    for (let i = 0; i < 500; i += 1) await store.set(`old${i}`, 'v', 1);
    now += 5_000;
    for (let i = 0; i < 1_100; i += 1) await store.set(`new${i}`, 'v', 600);
    expect(store.size).toBe(1_100);
  });

  it('keeps the cost of a write flat when the store is full', async () => {
    const perWrite = async (maxKeys: number): Promise<number> => {
      const store = memoryStore({ maxKeys });
      for (let i = 0; i < maxKeys; i += 1) await store.set(`fill${i}`, 'v', 600);
      const writes = 5_000;
      const start = performance.now();
      for (let i = 0; i < writes; i += 1) await store.set(`more${i}`, 'v', 600);
      return (performance.now() - start) / writes;
    };
    await perWrite(1_000); // warm up
    const small = await perWrite(1_000);
    const large = await perWrite(100_000);
    // A full purge on every write would make the large store roughly 100 times slower.
    expect(large).toBeLessThan(small * 15 + 0.05);
  });
});

// Redis through ioredis-mock (always) and a real server when REDIS_URL is set.
storeContract('redis (ioredis-mock)', async () => {
  const { default: RedisMock } = await import('ioredis-mock');
  const client = new RedisMock();
  return {
    store: redisStore(client as never, { prefix: 'test:' }),
    close: async () => void client.disconnect(),
  };
});

const url = process.env.REDIS_URL;
if (url !== undefined && url !== '') {
  storeContract('redis (REDIS_URL)', async () => {
    const { Redis } = await import('ioredis');
    const client = new Redis(url);
    return {
      store: redisStore(client, { prefix: `kelid-test-${Date.now()}:` }),
      close: async () => void client.disconnect(),
    };
  });
} else {
  describe.skip('redis (REDIS_URL)', () => {
    it('runs against a real server when REDIS_URL is set', () => {});
  });
}

describe('redis adapter details', () => {
  it('falls back to a Lua script when the server has no GETDEL', async () => {
    const calls: string[] = [];
    const data = new Map<string, string>();
    const client = {
      async call(command: string, ...args: (string | number)[]) {
        calls.push(command);
        if (command === 'GETDEL') throw new Error("ERR unknown command 'GETDEL'");
        if (command === 'SET') {
          data.set(String(args[0]), String(args[1]));
          return 'OK';
        }
        if (command === 'EVAL') {
          const key = String(args[2]);
          const value = data.get(key) ?? null;
          data.delete(key);
          return value;
        }
        return null;
      },
    };
    const store = redisStore(client, { prefix: '' });
    await store.set('a', 'v', 10);
    expect(await store.getDel('a')).toBe('v');
    expect(await store.getDel('a')).toBeNull();
    expect(calls.filter((c) => c === 'GETDEL')).toHaveLength(1);
  });

  it('works with a node-redis style client (sendCommand)', async () => {
    const sent: string[][] = [];
    const store = redisStore({
      async sendCommand(args: string[]) {
        sent.push(args);
        return args[0] === 'SET' ? 'OK' : null;
      },
    });
    expect(await store.set('x', 'y', 5)).toBe(true);
    expect(sent[0]).toEqual(['SET', 'kelid:x', 'y', 'EX', '5']);
  });

  it('rejects a client without a raw command API', async () => {
    const store = redisStore({});
    await expect(store.get('a')).rejects.toThrow(/call\(\) nor sendCommand/);
  });
});
