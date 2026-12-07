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
