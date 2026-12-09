import { describe, expect, it } from 'vitest';
import { createClearance } from '../src/clearance.js';
import { createGate } from '../src/gate.js';
import { handleChallengeRequest } from '../src/http/common.js';
import { createKelid } from '../src/kelid.js';
import { createRisk } from '../src/risk.js';
import { memoryStore } from '../src/stores/memory.js';
import { fakeClock, knownPuzzle, SECRET, solve } from './support.js';

const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36';

function world(overrides: { pow?: { difficulty: number } } = {}) {
  const clock = fakeClock();
  const store = memoryStore({ clock });
  const kelid = createKelid({
    secret: SECRET,
    store,
    clock,
    puzzleSource: knownPuzzle,
    pow: overrides.pow ?? { difficulty: 100 },
  });
  const risk = createRisk({ store, clock });
  const gate = createGate({ kelid, risk, store, clock, challengeLimits: false });
  return { clock, store, kelid, risk, gate };
}

describe('security: one-time use under concurrency', () => {
  it('parallel submissions of one solution yield exactly one ok', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', type: 'slider' });
    const solution = await solve(challenge);
    w.clock.advance(2000);
    const verdicts = await Promise.all(
      Array.from({ length: 8 }, () => w.kelid.verify(solution, { action: 'login' })),
    );
    expect(verdicts.filter((v) => v.ok)).toHaveLength(1);
    for (const v of verdicts.filter((item) => !item.ok))
      expect(v).toMatchObject({ reason: 'expired' });
  });

  it('a wrong answer burns the challenge and only ever says "invalid"', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', type: 'slider' });
    w.clock.advance(2000);
    const wrong = await solve(challenge, { x: 1, y: 1 });
    expect(await w.kelid.verify(wrong, { action: 'login' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    // The correct answer afterwards is no longer accepted: no second guess on one puzzle.
    const right = await solve(challenge);
    expect(await w.kelid.verify(right, { action: 'login' })).toEqual({
      ok: false,
      reason: 'expired',
    });
  });
});

describe('security: anti trace replay', () => {
  it('rejects a replayed keyboard trace as well as a pointer trace', async () => {
    const w = world();
    const first = await w.kelid.challenge({ action: 'login', type: 'scale' });
    const s1 = await solve(first);
    w.clock.advance(2000);
    expect((await w.kelid.verify(s1, { action: 'login' })).ok).toBe(true);

    const second = await w.kelid.challenge({ action: 'login', type: 'scale' });
    const s2 = await solve(second, { trace: s1.trace });
    w.clock.advance(2000);
    expect(await w.kelid.verify(s2, { action: 'login' })).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('security: shifted replay', () => {
  it('rejects a recorded pointer trace replayed shifted in time and space', async () => {
    const w = world();
    const first = await w.kelid.challenge({ action: 'login', type: 'slider' });
    const s1 = await solve(first);
    w.clock.advance(2000);
    expect((await w.kelid.verify(s1, { action: 'login' })).ok).toBe(true);

    // The same drag replayed later and elsewhere on the page (every delta unchanged).
    const jittered = (s1.trace ?? []).map((sample) => ({
      t: sample.t + 37,
      x: sample.x + 11,
      y: sample.y - 6,
    }));
    const second = await w.kelid.challenge({ action: 'login', type: 'slider' });
    const s2 = await solve(second, { trace: jittered });
    w.clock.advance(2000);
    expect(await w.kelid.verify(s2, { action: 'login' })).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('security: adaptive proof of work stays solvable', () => {
  it('never scales beyond ADAPTIVE_POW_MAX, and never lowers a higher configured base', async () => {
    const { ADAPTIVE_POW_MAX } = await import('../src/pow.js');
    const scaled = world({ pow: { difficulty: 2_000_000 } });
    for (let i = 0; i < 30; i += 1) {
      await scaled.gate.recordOutcome({ action: 'login', keys: { ip: '203.0.113.32' } }, 'failure');
    }
    const challenge = await scaled.gate.challenge({ action: 'login', ip: '203.0.113.32' });
    expect(challenge.pow?.maxNumber).toBe(ADAPTIVE_POW_MAX);
  }, 30_000);
});

describe('security: costly-action budget input', () => {
  it('a non-finite or huge cost never passes for free and never spins', async () => {
    const clock = fakeClock();
    const store = memoryStore({ clock });
    const w = world();
    const clearance = createClearance({ store, clock, costlyBudget: 3 });
    const scope = { action: 'sms', ip: '203.0.113.9', deviceId: 'dev-1' };
    const assessment = { score: 0, underAttack: false, reasons: [], degraded: false };
    const challenge = await w.kelid.challenge({ action: 'sms', type: 'slider' });
    w.clock.advance(2000);
    const verdict = await w.kelid.verify(await solve(challenge), { action: 'sms' });
    if (!verdict.ok) throw new Error('setup');
    expect(await clearance.grant(verdict.proof, scope, assessment, 1)).toBe(true);
    for (const cost of [Number.NaN, Number.POSITIVE_INFINITY, 1e12]) {
      await clearance.grant(verdict.proof, scope, assessment, 1);
      const started = Date.now();
      expect(await clearance.check(scope, assessment, cost)).toBe(false);
      expect(Date.now() - started).toBeLessThan(500);
    }
  });
});

describe('security: failure counters cannot be dodged by respelling', () => {
  it('counts the account case-, space- and width-insensitively', async () => {
    const w = world();
    const keys = (account: string) => ({ ip: '203.0.113.20', account });
    for (const spelling of ['Bob', ' bob ', '\uFF42\uFF4F\uFF42']) {
      await w.risk.recordOutcome('login', keys(spelling), 'failure');
    }
    const since = w.clock() - 60_000;
    const failures = await w.risk.failuresSince({ ip: '198.51.100.1', account: 'BOB' }, {}, since);
    expect(failures).toBe(3);
  });
});

describe('security: adaptive proof of work', () => {
  it('grows with the failures of the address and ignores other addresses', async () => {
    const w = world({ pow: { difficulty: 100 } });
    const base = await w.gate.challenge({ action: 'login', ip: '203.0.113.30' });
    expect(base.pow?.maxNumber).toBe(100);
    for (let i = 0; i < 4; i += 1) {
      await w.gate.recordOutcome(
        { action: 'login', keys: { ip: '203.0.113.30' }, signals: { deviceId: `d${i}` } },
        'failure',
      );
    }
    const scaled = await w.gate.challenge({ action: 'login', ip: '203.0.113.30' });
    expect(scaled.pow?.maxNumber).toBe(400);
    const other = await w.gate.challenge({ action: 'login', ip: '192.0.2.77' });
    expect(other.pow?.maxNumber).toBe(100);
  });

  it('is capped at 8x', async () => {
    const w = world({ pow: { difficulty: 100 } });
    for (let i = 0; i < 30; i += 1) {
      await w.gate.recordOutcome({ action: 'login', keys: { ip: '203.0.113.31' } }, 'failure');
    }
    const challenge = await w.gate.challenge({ action: 'login', ip: '203.0.113.31' });
    expect(challenge.pow?.maxNumber).toBe(800);
  });
});

describe('security: challenge endpoint input', () => {
  it('refuses an empty deviceId (it would bind every such client to one shared key)', async () => {
    const w = world();
    const response = await handleChallengeRequest(
      w.gate,
      { action: 'login', deviceId: '' },
      { ip: '203.0.113.40' },
    );
    expect(response.status).toBe(400);
  });
});

describe('security: gate leaks nothing about why a solution failed', () => {
  it('answers with level and a coarse reason only', async () => {
    const w = world();
    const keys = { ip: '203.0.113.50', account: 'a' };
    const request = {
      action: 'login',
      keys,
      signals: { deviceId: 'dev', jsOk: true },
      userAgent: BROWSER,
      minLevel: 'captcha' as const,
    };
    const challenge = await w.gate.challenge({ action: 'login', ip: keys.ip, deviceId: 'dev' });
    w.clock.advance(2000);
    const bad = await solve(challenge, { x: 1, y: 1, angle: 1, scale: 0.5, taps: [] });
    const error = await w.gate.enforce({ ...request, solution: bad }).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'challenge_required' });
    expect(Object.keys((error as { body: object }).body).sort()).toEqual(
      ['action', 'error', 'level', 'reason'].sort(),
    );
    expect((error as { body: { reason: string } }).body.reason).toBe('invalid');
  });
});

describe('security: defaults decided after the review', () => {
  it('leaves the one-number scale puzzle out of the default types', async () => {
    const { DEFAULT_KELID_TYPES, KELID_TYPES } = await import('../src/types.js');
    expect(DEFAULT_KELID_TYPES).not.toContain('scale');
    expect(DEFAULT_KELID_TYPES.length).toBe(KELID_TYPES.length - 1);
  });

  it('a client that declares automation reaches the puzzle level on that signal alone', async () => {
    const w = world();
    const assessment = await w.risk.assess(
      'login',
      { ip: '203.0.113.60' },
      {
        signals: { jsOk: true, webdriver: true, fillTimeMs: 4000, deviceId: 'w1' },
        userAgent: BROWSER,
      },
    );
    expect(assessment.level).toBe('captcha');
  });

  it('refuses a fetch handler that has no way to know the client address', async () => {
    const { kelidWeb, kelidWebGate } = await import('../src/http/web.js');
    const w = world();
    expect(() => kelidWeb(w.gate)).toThrow(/trustProxy/);
    expect(() => kelidWebGate({ gate: w.gate, action: 'login' })).toThrow(/trustProxy/);
    expect(() => kelidWeb(w.gate, { ip: () => '203.0.113.1' })).not.toThrow();
  });

  it('rate limits the accessible challenge and makes it cost more proof of work', async () => {
    const clock = fakeClock();
    const store = memoryStore({ clock });
    const kelid = createKelid({
      secret: SECRET,
      store,
      clock,
      puzzleSource: knownPuzzle,
      pow: { difficulty: 100 },
      accessible: true,
    });
    const risk = createRisk({ store, clock });
    // challengeLimits: false does not lift the accessible limit.
    const gate = createGate({ kelid, risk, store, clock, challengeLimits: false });
    const ask = () => gate.challenge({ action: 'login', ip: '203.0.113.70', accessible: true });
    const first = await ask();
    expect(first.pow?.maxNumber).toBe(400);
    for (let i = 1; i < 5; i += 1) await ask();
    await expect(ask()).rejects.toMatchObject({ code: 'rate_limited' });
    // A picture puzzle for the same address is still available.
    await expect(gate.challenge({ action: 'login', ip: '203.0.113.70' })).resolves.toBeDefined();
  });
});
