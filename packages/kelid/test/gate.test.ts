import { describe, expect, it } from 'vitest';
import {
  createClearance,
  createGate,
  createKelid,
  createRisk,
  KelidGateError,
  memoryStore,
  solvePow,
  type GateRequest,
  type KelidStore,
} from '../src/index.js';
import { fakeClock, knownPuzzle, SECRET, solve } from './support.js';

const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';

function world(options: { store?: KelidStore; clearance?: boolean; costlyBudget?: number } = {}) {
  const clock = fakeClock();
  const store = options.store ?? memoryStore({ clock });
  const kelid = createKelid({
    secret: SECRET,
    store,
    clock,
    puzzleSource: knownPuzzle,
    pow: { difficulty: 300 },
  });
  const errors: unknown[] = [];
  const risk = createRisk({ store, clock, onError: (e) => errors.push(e) });
  const clearance =
    options.clearance === false
      ? undefined
      : createClearance({ store, risk, clock, costlyBudget: options.costlyBudget ?? 3 });
  const gate = createGate({ kelid, risk, store, clearance, clock, onError: (e) => errors.push(e) });
  const request = (over: Partial<GateRequest> = {}): GateRequest => ({
    action: 'login',
    keys: { ip: '203.0.113.7', account: 'alice', subject: 'alice' },
    signals: { deviceId: 'dev-alice', jsOk: true, fillTimeMs: 4000 },
    userAgent: BROWSER,
    ...over,
  });
  /** Requests a challenge like the browser would and solves it like a person. */
  const solved = async (req: GateRequest, level: 'captcha' | 'pow' = 'captcha') => {
    const challenge = await gate.challenge({
      action: req.action,
      ip: req.keys.ip,
      deviceId: req.signals?.deviceId,
      level,
    });
    clock.advance(5000);
    return solve(challenge);
  };
  /** One login attempt: gate, then the (fake) credential check. */
  const attempt = async (req: GateRequest, passwordOk: boolean) => {
    const result = await gate.enforce(req);
    await gate.recordOutcome(req, passwordOk ? 'success' : 'failure');
    return result;
  };
  const levelOf = async (req: GateRequest) => {
    try {
      return (await gate.enforce(req)).level;
    } catch (error) {
      if (error instanceof KelidGateError) {
        return error.code === 'blocked' ? 'block' : (error.details.level ?? error.code);
      }
      throw error;
    }
  };
  return { clock, store, kelid, risk, clearance, gate, errors, request, solved, attempt, levelOf };
}

const refusal = async (promise: Promise<unknown>): Promise<KelidGateError> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(KelidGateError);
    return error as KelidGateError;
  }
  throw new Error('expected the gate to refuse');
};

describe('scenario: a normal user', () => {
  it('passes without friction, and a typo costs at most a little proof of work', async () => {
    const w = world();
    const req = w.request();
    expect((await w.attempt(req, true)).level).toBe('allow');
    w.clock.advance(60_000);
    // One typo.
    expect((await w.attempt(req, false)).level).toBe('allow');
    w.clock.advance(60_000);
    expect((await w.attempt(req, true)).level).toBe('allow');
  });

  it('escalates allow -> pow -> captcha -> block with repeated failures, and a puzzle lets them continue', async () => {
    const w = world();
    const req = w.request();
    const levels: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      levels.push((await w.attempt(req, false)).level);
      w.clock.advance(20_000);
    }
    expect(levels).toEqual(['allow', 'allow']);
    // Third attempt: the score reached the pow band; solving a pow challenge is enough.
    const third = await refusal(w.gate.enforce(req));
    expect(third.status).toBe(403);
    expect(third.details).toMatchObject({ level: 'pow', action: 'login' });
    expect(third.details.reason).toBeUndefined();
    const solution = await w.solved(req, 'pow');
    expect((await w.attempt({ ...req, solution }, false)).level).toBe('pow');
    w.clock.advance(20_000);
    // Now a puzzle is required.
    const fourth = await refusal(w.gate.enforce(req));
    expect(fourth.details.level).toBe('captcha');
    const puzzle = await w.solved(req);
    expect((await w.attempt({ ...req, solution: puzzle }, false)).level).toBe('captcha');
  });

  it('a wrong puzzle answer says invalid, a lapsed one says expired', async () => {
    const w = world();
    const req = w.request({ minLevel: 'captcha' });
    const wrong = await w.solved(req);
    const bad = await refusal(
      w.gate.enforce({
        ...req,
        solution: { ...wrong, x: 1, y: 1, angle: 1, scale: 0.01, taps: [] },
      }),
    );
    expect(bad.details).toMatchObject({ level: 'captcha', reason: 'invalid' });
    const stale = await w.solved(req);
    w.clock.advance(200_000);
    const lapsed = await refusal(w.gate.enforce({ ...req, solution: stale }));
    expect(lapsed.details.reason).toBe('expired');
  });

  it('wrong puzzle answers count as failures in the risk engine and bound blind guessers (expired does not)', async () => {
    const w = world();
    const req = w.request({ minLevel: 'captcha' });
    // Expired challenges are never judged and must not increase failure counters.
    for (let i = 0; i < 6; i += 1) {
      const stale = await w.solved(req);
      w.clock.advance(200_000);
      const res = await refusal(w.gate.enforce({ ...req, solution: stale }));
      expect(res.details.reason).toBe('expired');
    }
    expect(await w.risk.failuresSince(req.keys, { signals: req.signals }, 0)).toBe(0);

    // Wrong answers count as failures and eventually block the guesser.
    let blocked = false;
    for (let i = 0; i < 6; i += 1) {
      const wrong = await w.solved(req);
      try {
        await w.gate.enforce({
          ...req,
          solution: { ...wrong, x: 1, y: 1, angle: 1, scale: 0.01, taps: [] },
        });
      } catch (error) {
        if (error instanceof KelidGateError && error.code === 'blocked') {
          blocked = true;
          break;
        }
      }
    }
    expect(blocked).toBe(true);
    expect(await w.risk.failuresSince(req.keys, { signals: req.signals }, 0)).toBeGreaterThan(0);
  });
});

describe('scenario: double submit and parallel requests', () => {
  it('one solution lets exactly one of many parallel submissions through', async () => {
    const w = world({ clearance: false });
    const req = w.request({ minLevel: 'captcha' });
    const solution = await w.solved(req);
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => w.gate.enforce({ ...req, solution })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const reasons = results.flatMap((r) =>
      r.status === 'rejected' ? [(r.reason as KelidGateError).details.reason] : [],
    );
    expect(reasons.every((reason) => reason === 'expired')).toBe(true);
  });
});

describe('scenario: credential stuffing', () => {
  it('many accounts from one address are blocked well before they succeed', async () => {
    const w = world();
    let blockedAt = -1;
    for (let i = 0; i < 40; i += 1) {
      const req = w.request({
        keys: { ip: '198.51.100.9', account: `user${i}`, subject: `user${i}` },
        signals: { deviceId: 'stuffer', jsOk: true, fillTimeMs: 3000 },
      });
      try {
        const result = await w.gate.enforce(req);
        void result;
      } catch (error) {
        if ((error as KelidGateError).code === 'blocked') {
          blockedAt = i;
          break;
        }
      }
      await w.gate.recordOutcome(req, 'failure');
      w.clock.advance(2_000);
    }
    expect(blockedAt).toBeGreaterThan(0);
    expect(blockedAt).toBeLessThan(10);
  });

  it('spreading over a whole /24 is counted together', async () => {
    const w = world();
    for (let i = 0; i < 14; i += 1) {
      await w.gate.recordOutcome(
        w.request({
          keys: { ip: `192.0.2.${i + 10}`, account: `v${i}`, subject: `v${i}` },
          signals: { jsOk: true },
        }),
        'failure',
      );
    }
    const assessment = await w.risk.assess(
      'login',
      { ip: '192.0.2.200', account: 'someone-new' },
      {
        signals: { jsOk: true },
        userAgent: BROWSER,
      },
    );
    expect(assessment.reasons).toContain('ipPrefixFailures15m');
  });

  it('the block lasts and then relaxes as the 15-minute window passes', async () => {
    const w = world();
    const req = w.request();
    for (let i = 0; i < 6; i += 1) {
      await w.gate.recordOutcome(req, 'failure');
    }
    const blocked = await refusal(w.gate.enforce(req));
    expect(blocked).toMatchObject({ code: 'blocked', status: 429 });
    expect(blocked.headers['Retry-After']).toBe('300');
    expect(blocked.body).toEqual({ error: 'blocked', retryAfterSeconds: 300 });
    w.clock.advance(16 * 60_000);
    const later = await w.levelOf(req);
    expect(['allow', 'pow']).toContain(later);
  });
});

describe('scenario: bots', () => {
  it('a plain HTTP bot (no JS signal, script user agent) must solve a puzzle at once and is blocked when it keeps failing', async () => {
    const w = world();
    const bot: GateRequest = {
      action: 'login',
      keys: { ip: '203.0.113.50', account: 'a', subject: 'a' },
      userAgent: 'curl/8.4.0',
    };
    const first = await refusal(w.gate.enforce(bot));
    expect(first.details).toMatchObject({ level: 'captcha' });
    for (let i = 0; i < 3; i += 1) await w.gate.recordOutcome(bot, 'failure');
    expect((await refusal(w.gate.enforce(bot))).code).toBe('blocked');
  });

  it('webdriver plus an instant form fill escalates', async () => {
    const w = world();
    const assessment = await w.risk.assess(
      'login',
      { ip: '203.0.113.60' },
      {
        signals: { jsOk: true, webdriver: true, fillTimeMs: 50, deviceId: 'd' },
        userAgent: BROWSER,
      },
    );
    expect(assessment.reasons).toEqual(expect.arrayContaining(['webdriver', 'fastFill']));
    expect(assessment.level).toBe('captcha');
  });

  it('a script that solves the puzzle gets no clearance', async () => {
    const w = world();
    const req = w.request({
      signals: { deviceId: 'bot', jsOk: true, webdriver: true, fillTimeMs: 50 },
    });
    expect((await refusal(w.gate.enforce(req))).details.level).toBe('captcha');
    const solution = await w.solved(req);
    expect((await w.gate.enforce({ ...req, solution })).level).toBe('captcha');
    // No clearance: the next request is refused again (a declared automation client may even be
    // blocked outright once the request velocity adds up).
    expect(['challenge_required', 'blocked']).toContain((await refusal(w.gate.enforce(req))).code);
  });
});

describe('scenario: recovery after success', () => {
  it('a successful sign-in forgets the account failures and trusts the device', async () => {
    const w = world();
    const req = w.request();
    for (let i = 0; i < 3; i += 1) await w.gate.recordOutcome(req, 'failure');
    const before = await w.risk.assess('login', req.keys, {
      signals: req.signals,
      userAgent: BROWSER,
    });
    expect(before.reasons).toContain('accountFailures15m');
    await w.gate.recordOutcome(req, 'success');
    const after = await w.risk.assess('login', req.keys, {
      signals: req.signals,
      userAgent: BROWSER,
    });
    expect(after.reasons).not.toContain('accountFailures15m');
    expect(after.score).toBeLessThan(before.score);
    // The device is now known: another device is a little more suspicious than this one.
    const other = await w.risk.assess('login', req.keys, {
      signals: { ...req.signals, deviceId: 'new-phone' },
      userAgent: BROWSER,
    });
    expect(other.reasons).toContain('newDevice');
    expect(after.reasons).not.toContain('newDevice');
  });
});

describe('solve clearance and the costly-action budget', () => {
  it('a solved puzzle clears following cheap actions', async () => {
    const w = world();
    const req = w.request();
    for (let i = 0; i < 4; i += 1) await w.gate.recordOutcome(req, 'failure');
    const solution = await w.solved(req);
    const first = await w.gate.enforce({ ...req, solution });
    expect(first.level).toBe('captcha');
    const next = await w.gate.enforce(req);
    expect(next).toMatchObject({ level: 'captcha', cleared: true });
  });

  it('a clearance ends when failures pile up afterwards', async () => {
    const w = world();
    const req = w.request({ minLevel: 'captcha' });
    await w.gate.enforce({ ...req, solution: await w.solved(req) });
    expect((await w.gate.enforce(req)).cleared).toBe(true);
    for (let i = 0; i < 3; i += 1) await w.gate.recordOutcome(req, 'failure');
    const error = await refusal(w.gate.enforce(req));
    expect(['challenge_required', 'blocked']).toContain(error.code);
  });

  it('covers only a limited number of costly actions (e.g. SMS sends), then asks again', async () => {
    const w = world({ costlyBudget: 3 });
    const sms = w.request({ action: 'send-sms', minLevel: 'captcha', cost: 1 });
    // First send: needs the puzzle.
    expect((await refusal(w.gate.enforce(sms))).details.level).toBe('captcha');
    expect((await w.gate.enforce({ ...sms, solution: await w.solved(sms) })).cleared).toBe(false);
    // Two more sends ride on the clearance (budget 3 including the first).
    expect((await w.gate.enforce(sms)).cleared).toBe(true);
    expect((await w.gate.enforce(sms)).cleared).toBe(true);
    // The fourth needs a new puzzle.
    expect((await refusal(w.gate.enforce(sms))).details.level).toBe('captcha');
    expect((await w.gate.enforce({ ...sms, solution: await w.solved(sms) })).level).toBe('captcha');
    expect((await w.gate.enforce(sms)).cleared).toBe(true);
  });

  it('the budget holds under concurrency: of 10 parallel costly sends exactly the budget passes', async () => {
    const w = world({ costlyBudget: 3 });
    const sms = w.request({ action: 'send-sms', minLevel: 'captcha', cost: 1 });
    await w.gate.enforce({ ...sms, solution: await w.solved(sms) });
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => w.gate.enforce(sms)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
  });

  it('cheap actions do not spend the budget', async () => {
    const w = world({ costlyBudget: 1 });
    const req = w.request({ minLevel: 'captcha' });
    await w.gate.enforce({ ...req, solution: await w.solved(req) });
    for (let i = 0; i < 5; i += 1) expect((await w.gate.enforce(req)).cleared).toBe(true);
  });

  it('a block revokes the clearance', async () => {
    const w = world();
    const req = w.request({ minLevel: 'captcha' });
    await w.gate.enforce({ ...req, solution: await w.solved(req) });
    for (let i = 0; i < 7; i += 1) await w.gate.recordOutcome(req, 'failure');
    expect((await refusal(w.gate.enforce(req))).code).toBe('blocked');
    w.clock.advance(20 * 60_000);
    expect((await refusal(w.gate.enforce(req))).code).toBe('challenge_required');
  });
});

describe('challenge issuance is rate limited', () => {
  it('stops puzzle harvesting per address and per device, with Retry-After', async () => {
    const w = world();
    const ask = (ip: string, deviceId?: string) =>
      w.gate.challenge({ action: 'login', ip, deviceId });
    for (let i = 0; i < 20; i += 1) await ask('203.0.113.1');
    const limited = await refusal(ask('203.0.113.1'));
    expect(limited).toMatchObject({ code: 'rate_limited', status: 429 });
    expect(limited.details.retryAfterSeconds).toBeGreaterThan(0);
    // Another address is fine; the same device from many addresses is not.
    await ask('203.0.113.2');
    for (let i = 0; i < 20; i += 1) await ask(`198.51.${i}.1`, 'harvester');
    expect((await refusal(ask('198.51.99.1', 'harvester'))).code).toBe('rate_limited');
    // The window slides.
    w.clock.advance(61_000);
    await ask('203.0.113.1');
  });
});

describe('fail safe when the store is down', () => {
  function flaky() {
    const clock = fakeClock();
    const inner = memoryStore({ clock });
    let down = false;
    const guard = <T extends (...args: never[]) => Promise<unknown>>(fn: T): T =>
      ((...args: never[]) => (down ? Promise.reject(new Error('store down')) : fn(...args))) as T;
    const store: KelidStore = {
      set: guard(inner.set),
      get: guard(inner.get),
      getDel: guard(inner.getDel),
      del: guard(inner.del),
      incr: guard(inner.incr),
      windowHit: guard(inner.windowHit),
      windowAdd: guard(inner.windowAdd),
      windowCount: guard(inner.windowCount),
      distinctAdd: guard(inner.distinctAdd),
      distinctCount: guard(inner.distinctCount),
      distinctHas: guard(inner.distinctHas),
    };
    return { store, set: (value: boolean) => (down = value), clock };
  }

  it('scores stricter (degraded), never throws, and refuses challenges it cannot check', async () => {
    const f = flaky();
    const w = world({ store: f.store });
    const req = w.request();
    expect((await w.gate.enforce(req)).level).toBe('allow');
    f.set(true);
    const assessment = await w.risk.assess('login', req.keys, {
      signals: req.signals,
      userAgent: BROWSER,
    });
    expect(assessment).toMatchObject({ degraded: true, level: 'pow' });
    expect(w.errors.length).toBeGreaterThan(0);
    // pow level needs the store to verify: fail closed.
    const unavailable = await refusal(
      w.gate.enforce({ ...req, solution: { id: 'a'.repeat(32), powNumber: 1 } }),
    );
    expect(unavailable).toMatchObject({ code: 'unavailable', status: 503 });
    // Outcomes are best effort.
    await expect(w.gate.recordOutcome(req, 'failure')).resolves.toBeUndefined();
    // Challenge issuance: rate limiter fails safe (denies) while the store is down.
    expect((await refusal(w.gate.challenge({ action: 'login', ip: '1.2.3.4' }))).code).toBe(
      'rate_limited',
    );
    f.set(false);
    expect((await w.gate.enforce(req)).level).toBe('allow');
  });
});

describe('counters under concurrency', () => {
  it('records every concurrent failure exactly once', async () => {
    const w = world();
    const req = w.request();
    await Promise.all(Array.from({ length: 60 }, () => w.gate.recordOutcome(req, 'failure')));
    const since = w.clock() - 60_000;
    expect(await w.risk.failuresSince(req.keys, { signals: req.signals }, since)).toBe(60);
  });

  it('parallel assessments each count towards velocity', async () => {
    const w = world();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        w.risk.assess(
          'login',
          { ip: '203.0.113.99' },
          { signals: { jsOk: true }, userAgent: BROWSER },
        ),
      ),
    );
    expect(Math.max(...results.map((r) => r.score))).toBeGreaterThanOrEqual(results[0]!.score);
    const final = await w.risk.assess(
      'login',
      { ip: '203.0.113.99' },
      { signals: { jsOk: true }, userAgent: BROWSER },
    );
    expect(final.reasons).toContain('ipVelocity1m');
  });

  it('solving an accessible non-visual challenge does not grant a 30-minute clearance', async () => {
    const clock = fakeClock();
    const store = memoryStore({ clock });
    const kelid = createKelid({
      secret: SECRET,
      store,
      clock,
      accessible: true,
      puzzleSource: knownPuzzle,
      pow: { difficulty: 300 },
    });
    const risk = createRisk({ store, clock });
    const clearance = createClearance({ store, risk, clock });
    const gate = createGate({ kelid, risk, store, clearance, clock });

    const req = {
      action: 'send-sms',
      keys: { ip: '198.51.100.50' },
      signals: { deviceId: 'acc-dev', jsOk: true, fillTimeMs: 3000 },
      userAgent: BROWSER,
      minLevel: 'captcha' as const,
      cost: 1,
    };

    const challenge = await gate.challenge({
      action: 'send-sms',
      ip: '198.51.100.50',
      deviceId: 'acc-dev',
      accessible: true,
    });
    const stored = JSON.parse((await store.get(`challenge:${challenge.id}`)) ?? '{}') as {
      puzzle: { expected: string };
    };
    const powNumber = challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0);
    clock.advance(2000);

    // First request succeeds with the accessible solution.
    const first = await gate.enforce({
      ...req,
      solution: { id: challenge.id, powNumber, text: stored.puzzle.expected, input: 'keyboard' },
    });
    expect(first.level).toBe('captcha');
    expect(first.cleared).toBe(false);

    // Second request without a new solution must still require a challenge (no clearance granted).
    const second = await refusal(gate.enforce(req));
    expect(second).toMatchObject({ code: 'challenge_required', details: { level: 'captcha' } });
  });

  it('scores untrusted synthetic events and scales PoW difficulty 3x during attack mode', async () => {
    const clock = fakeClock();
    const store = memoryStore({ clock });
    const kelid = createKelid({
      secret: SECRET,
      store,
      clock,
      puzzleSource: knownPuzzle,
      pow: { difficulty: 300 },
    });
    const risk = createRisk({
      store,
      clock,
      config: { attackMode: { failuresThreshold: 3, windowMinutes: 5, scoreBoost: 30 } },
    });
    const gate = createGate({ kelid, risk, store, clock });

    const assessment = await risk.assess(
      'login',
      { ip: '198.51.100.77' },
      { signals: { deviceId: 'bot-1', jsOk: true, untrusted: true }, userAgent: BROWSER },
    );
    expect(assessment.reasons).toContain('untrusted');
    expect(assessment.score).toBeGreaterThanOrEqual(35);

    // Normal challenge uses base PoW difficulty (300).
    const normal = await gate.challenge({ action: 'login', ip: '198.51.100.77' });
    expect(normal.pow?.maxNumber).toBe(300);

    // Push cluster into attack mode (3 failures).
    for (let i = 0; i < 3; i += 1) {
      await gate.recordOutcome(
        { action: 'login', keys: { ip: `198.51.100.${80 + i}` } },
        'failure',
      );
    }
    expect(await risk.isUnderAttack()).toBe(true);

    // Under attack, gate automatically scales PoW difficulty by 3x (900).
    const underAttack = await gate.challenge({ action: 'login', ip: '198.51.100.77' });
    expect(underAttack.pow?.maxNumber).toBe(900);
  });
});
