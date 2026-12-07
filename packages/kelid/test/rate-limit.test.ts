import { describe, expect, it } from 'vitest';
import {
  createRateLimiter,
  dimensionKeys,
  ipPrefix,
  memoryStore,
  resolveRiskConfig,
  scoreRisk,
  EMPTY_SNAPSHOT,
} from '../src/index.js';
import { fakeClock } from './support.js';

describe('rate limiter', () => {
  it('allows `limit` events per sliding window and reports when to retry', async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({
      store: memoryStore({ clock }),
      clock,
      rules: { sms: { limit: 3, windowSeconds: 60 } },
    });
    expect((await limiter.consume('sms', '1.1.1.1')).remaining).toBe(2);
    clock.advance(10_000);
    await limiter.consume('sms', '1.1.1.1');
    await limiter.consume('sms', '1.1.1.1');
    const denied = await limiter.consume('sms', '1.1.1.1');
    expect(denied).toMatchObject({ allowed: false, retryAfterSeconds: 50 });
    // Other keys are independent; refused events are not counted.
    expect((await limiter.consume('sms', '2.2.2.2')).allowed).toBe(true);
    clock.advance(50_001);
    expect((await limiter.consume('sms', '1.1.1.1')).allowed).toBe(true);
  });

  it('never exceeds the limit under concurrency', async () => {
    const limiter = createRateLimiter({
      store: memoryStore(),
      rules: { a: { limit: 7, windowSeconds: 60 } },
    });
    const results = await Promise.all(Array.from({ length: 50 }, () => limiter.consume('a', 'k')));
    expect(results.filter((r) => r.allowed)).toHaveLength(7);
  });

  it('consumeAll stops at the first refusal and skips missing keys', async () => {
    const limiter = createRateLimiter({
      store: memoryStore(),
      rules: { ip: { limit: 1, windowSeconds: 60 }, device: { limit: 1, windowSeconds: 60 } },
    });
    expect(
      (
        await limiter.consumeAll([
          ['ip', '1.1.1.1'],
          ['device', undefined],
        ])
      ).allowed,
    ).toBe(true);
    const second = await limiter.consumeAll([
      ['ip', '1.1.1.1'],
      ['device', 'd'],
    ]);
    expect(second).toMatchObject({ allowed: false, rule: 'ip' });
  });

  it('hashes keys, validates rules and honours onStoreError', async () => {
    const store = memoryStore();
    const limiter = createRateLimiter({ store, rules: { a: { limit: 1, windowSeconds: 60 } } });
    await limiter.consume('a', 'user@example.com');
    expect(() =>
      createRateLimiter({ store, rules: { a: { limit: 0, windowSeconds: 60 } } }),
    ).toThrow();
    const broken = { ...store, windowHit: () => Promise.reject(new Error('down')) };
    const deny = createRateLimiter({
      store: broken,
      rules: { a: { limit: 1, windowSeconds: 60 } },
    });
    expect((await deny.consume('a', 'k')).allowed).toBe(false);
    const allow = createRateLimiter({
      store: broken,
      onStoreError: 'allow',
      rules: { a: { limit: 1, windowSeconds: 60 } },
    });
    expect((await allow.consume('a', 'k')).allowed).toBe(true);
  });

  it('offers per-dimension keys including the /24 and /48 prefix', () => {
    expect(ipPrefix('203.0.113.77')).toBe('203.0.113.0/24');
    expect(ipPrefix('::ffff:203.0.113.77')).toBe('203.0.113.0/24');
    expect(ipPrefix('2001:db8:abcd:12::1')).toBe('2001:0db8:abcd::/48');
    expect(ipPrefix('not-an-ip')).toBe('not-an-ip');
    expect(dimensionKeys({ ip: '203.0.113.77', device: 'd', account: 'a' })).toEqual({
      ip: '203.0.113.77',
      ipPrefix: '203.0.113.0/24',
      device: 'd',
      account: 'a',
    });
  });
});

describe('risk configuration and scoring', () => {
  it('merges overrides over documented defaults and validates them', () => {
    const config = resolveRiskConfig({
      thresholds: { block: 120 },
      factors: { ipFailures15m: { cap: 10 } },
    });
    expect(config.thresholds).toEqual({ pow: 30, captcha: 60, block: 120 });
    expect(config.factors.ipFailures15m).toEqual({ perUnit: 4, cap: 10 });
    expect(() => resolveRiskConfig({ thresholds: { pow: 70 } })).toThrow(/thresholds/);
    expect(() => resolveRiskConfig({ signals: { webdriver: -1 } })).toThrow(/>= 0/);
    expect(() => resolveRiskConfig({ nonsense: 1 } as never)).toThrow(/unknown/);
  });

  it('is a pure function with capped factors', () => {
    const config = resolveRiskConfig();
    const input = {
      snapshot: { ...EMPTY_SNAPSHOT, accountFailures15m: 1000 },
      signals: { jsOk: true },
      userAgent: 'Mozilla/5.0',
    };
    const a = scoreRisk(input, config);
    expect(a).toEqual(scoreRisk(input, config));
    expect(a.score).toBe(60);
    expect(a.level).toBe('captcha');
    expect(scoreRisk({ ...input, degraded: true }, config).score).toBe(90);
  });
});
