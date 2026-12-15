import { createHash } from 'node:crypto';
import { ipPrefix } from './ip.js';
import type { KelidStore } from './store.js';

/** At most `limit` events per sliding window of `windowSeconds`. */
export interface RateLimitRule {
  readonly limit: number;
  readonly windowSeconds: number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  /** Seconds until one more event is allowed (0 when allowed). */
  readonly retryAfterSeconds: number;
  /** Events left in the current window. */
  readonly remaining: number;
  /** The rule that refused (for `consumeAll`). */
  readonly rule?: string;
}

export interface RateLimiterOptions<R extends string> {
  readonly store: KelidStore;
  /** Named rules, e.g. `{ 'challenge:ip': { limit: 20, windowSeconds: 60 } }`. */
  readonly rules: Readonly<Record<R, RateLimitRule>>;
  /**
   * What to do when the store fails: `deny` (default, fail safe) or `allow` (availability over
   * protection). Either way the call does not throw.
   */
  readonly onStoreError?: 'deny' | 'allow';
  readonly clock?: () => number;
  /** Receives store errors (logging). */
  readonly onError?: (error: unknown) => void;
}

export interface RateLimiter<R extends string> {
  /**
   * Counts one event of `rule` for `key` (an IP, a device id, an account, ...) unless the
   * window is full. Atomic across processes when the store is shared. Refused events are not
   * counted, so a client that keeps hammering does not extend its own lock-out.
   */
  consume(rule: R, key: string): Promise<RateLimitResult>;
  /**
   * Consumes every pair in order and stops at the first refusal. Not atomic across rules: the
   * pairs before the refusing one have already counted this event (the store cannot undo a count).
   */
  consumeAll(pairs: readonly (readonly [R, string | undefined])[]): Promise<RateLimitResult>;
}

/**
 * Sliding-window rate limiter on the Kelid store. Keys are hashed before they are stored, so
 * the store holds no raw addresses or identifiers.
 *
 * @example
 * const limiter = createRateLimiter({ store, rules: { 'sms:ip': { limit: 5, windowSeconds: 3600 } } });
 * const result = await limiter.consume('sms:ip', ip);
 * if (!result.allowed) res.set('Retry-After', String(result.retryAfterSeconds));
 */
export function createRateLimiter<R extends string>(
  options: RateLimiterOptions<R>,
): RateLimiter<R> {
  const clock = options.clock ?? Date.now;
  for (const [name, rule] of Object.entries(options.rules) as [string, RateLimitRule][]) {
    if (!(rule.limit >= 1) || !(rule.windowSeconds >= 1)) {
      throw new TypeError(`rate limit rule "${name}" needs limit >= 1 and windowSeconds >= 1`);
    }
  }

  async function consume(name: R, key: string): Promise<RateLimitResult> {
    const rule = options.rules[name];
    try {
      const result = await options.store.windowHit(
        `rl:${name}:${hash(key)}`,
        clock(),
        rule.windowSeconds * 1000,
        rule.limit,
      );
      return {
        allowed: result.allowed,
        retryAfterSeconds: result.allowed ? 0 : Math.max(1, Math.ceil(result.retryAfterMs / 1000)),
        remaining: Math.max(0, rule.limit - result.count),
        rule: name,
      };
    } catch (error) {
      options.onError?.(error);
      const allow = options.onStoreError === 'allow';
      return {
        allowed: allow,
        retryAfterSeconds: allow ? 0 : Math.min(30, rule.windowSeconds),
        remaining: 0,
        rule: name,
      };
    }
  }

  return {
    consume,
    async consumeAll(pairs) {
      let last: RateLimitResult = { allowed: true, retryAfterSeconds: 0, remaining: Infinity };
      for (const [rule, key] of pairs) {
        if (key === undefined || key === '') continue;
        last = await consume(rule, key);
        if (!last.allowed) return last;
      }
      return last;
    },
  };
}

/** Which dimensions of a request a limit can be keyed on. */
export interface RequestKeys {
  readonly ip?: string | undefined;
  readonly device?: string | undefined;
  readonly account?: string | undefined;
}

/** `ip`, its /24 (IPv4) or /48 (IPv6) prefix, the device and the account as separate keys. */
export function dimensionKeys(keys: RequestKeys): {
  ip?: string;
  ipPrefix?: string;
  device?: string;
  account?: string;
} {
  return {
    ...(keys.ip !== undefined && { ip: keys.ip, ipPrefix: ipPrefix(keys.ip) }),
    ...(keys.device !== undefined && { device: keys.device }),
    ...(keys.account !== undefined && { account: keys.account }),
  };
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 24);
}
