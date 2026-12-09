import type { KelidStore } from '../store.js';

/**
 * The part of a Redis client Kelid needs. It is satisfied by `ioredis` (`call`), by `node-redis`
 * v4/v5 (`sendCommand`) and by Valkey clients with either API; pass the client as it is.
 */
export interface RedisLikeClient {
  /** ioredis, Valkey GLIDE-style clients: `call('GET', key)`. */
  call?: (...args: never[]) => unknown;
  /** node-redis: `sendCommand(['GET', key])`. */
  sendCommand?: (...args: never[]) => unknown;
}

export interface RedisStoreOptions {
  /** Prepended to every key (a separate namespace per application). Default `kelid:`. */
  readonly prefix?: string;
}

const INCR = `
local value = redis.call('INCR', KEYS[1])
if value == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return value`;

const GETDEL = `
local value = redis.call('GET', KEYS[1])
if value then redis.call('DEL', KEYS[1]) end
return value`;

const WINDOW_HIT = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
if count >= limit then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  local retry = window
  if oldest[2] then retry = tonumber(oldest[2]) + window - now end
  if retry < 1 then retry = 1 end
  return {0, count, retry}
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
return {1, count + 1, 0}`;

const WINDOW_ADD = `
local now = tonumber(ARGV[1])
local retain = tonumber(ARGV[2])
local max = tonumber(ARGV[3])
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - retain)
redis.call('ZREMRANGEBYRANK', KEYS[1], 0, -(max + 1))
redis.call('PEXPIRE', KEYS[1], retain)
return 1`;

const DISTINCT_ADD = `
local cap = tonumber(ARGV[3])
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 or redis.call('SCARD', KEYS[1]) < cap then
  redis.call('SADD', KEYS[1], ARGV[1])
end
redis.call('EXPIRE', KEYS[1], ARGV[2])
return redis.call('SCARD', KEYS[1])`;

let sequence = 0;

/**
 * Store on Redis or Valkey, safe to share between any number of instances. Single use of a
 * challenge is `GETDEL` (Redis 6.2+; older servers fall back to a Lua script automatically),
 * counters and windows are Lua scripts, so each operation is atomic on the server.
 *
 * Every command goes through the client's raw-command API (`call` or `sendCommand`), so no
 * driver-specific code is needed and the same adapter works with ioredis, node-redis and Valkey
 * clients. Cluster mode: every
 * operation touches one key only.
 */
export function redisStore(client: RedisLikeClient, options: RedisStoreOptions = {}): KelidStore {
  const prefix = options.prefix ?? 'kelid:';
  const k = (key: string): string => `${prefix}${key}`;
  let getDelSupported = true;

  const run = async (command: string, ...args: (string | number)[]): Promise<unknown> => {
    if (typeof client.call === 'function') {
      return (client.call as (...a: (string | number)[]) => Promise<unknown>).call(
        client,
        command,
        ...args,
      );
    }
    if (typeof client.sendCommand === 'function') {
      return (client.sendCommand as (a: string[]) => Promise<unknown>).call(client, [
        command,
        ...args.map(String),
      ]);
    }
    // Clients without a raw command API (mocks): the ioredis-style method of the same name.
    const method = (client as Record<string, unknown>)[command.toLowerCase()];
    if (typeof method === 'function') {
      return (method as (...a: (string | number)[]) => Promise<unknown>).apply(client, args);
    }
    throw new TypeError('redisStore: the client has neither call() nor sendCommand()');
  };
  const evalScript = (
    script: string,
    key: string,
    ...args: (string | number)[]
  ): Promise<unknown> => run('EVAL', script, 1, k(key), ...args);
  const asNumber = (value: unknown): number => Number(value ?? 0);

  return {
    async set(key, value, ttlSeconds, opts) {
      const args: (string | number)[] = [k(key), value, 'EX', Math.max(1, Math.ceil(ttlSeconds))];
      if (opts?.nx === true) args.push('NX');
      return (await run('SET', ...args)) === 'OK';
    },
    async get(key) {
      const value = await run('GET', k(key));
      return value === null || value === undefined ? null : String(value);
    },
    async getDel(key) {
      let value: unknown;
      if (getDelSupported) {
        try {
          value = await run('GETDEL', k(key));
        } catch (error) {
          if (!/unknown command|ERR unknown/i.test(String(error))) throw error;
          getDelSupported = false;
          value = await evalScript(GETDEL, key);
        }
      } else {
        value = await evalScript(GETDEL, key);
      }
      return value === null || value === undefined ? null : String(value);
    },
    async del(...keys) {
      if (keys.length === 0) return 0;
      // One key per command keeps cluster mode working.
      let removed = 0;
      for (const key of keys) removed += asNumber(await run('DEL', k(key)));
      return removed;
    },
    async incr(key, ttlSeconds) {
      return asNumber(await evalScript(INCR, key, Math.max(1, Math.ceil(ttlSeconds))));
    },
    async windowHit(key, nowMs, windowMs, limit) {
      sequence = (sequence + 1) % 1_000_000;
      const member = `${nowMs}-${sequence}-${Math.random().toString(36).slice(2, 8)}`;
      const result = (await evalScript(
        WINDOW_HIT,
        key,
        nowMs,
        windowMs,
        limit,
        member,
      )) as unknown[];
      return {
        allowed: asNumber(result[0]) === 1,
        count: asNumber(result[1]),
        retryAfterMs: asNumber(result[2]),
      };
    },
    async windowAdd(key, nowMs, retainMs, maxEntries) {
      sequence = (sequence + 1) % 1_000_000;
      const member = `${nowMs}-${sequence}-${Math.random().toString(36).slice(2, 8)}`;
      await evalScript(WINDOW_ADD, key, nowMs, retainMs, maxEntries, member);
    },
    async windowCount(key, sinceMs) {
      return asNumber(await run('ZCOUNT', k(key), sinceMs, '+inf'));
    },
    async distinctAdd(key, member, ttlSeconds, cap) {
      return asNumber(
        await evalScript(DISTINCT_ADD, key, member, Math.max(1, Math.ceil(ttlSeconds)), cap),
      );
    },
    async distinctCount(key) {
      return asNumber(await run('SCARD', k(key)));
    },
    async distinctHas(key, member) {
      return asNumber(await run('SISMEMBER', k(key), member)) === 1;
    },
  };
}
