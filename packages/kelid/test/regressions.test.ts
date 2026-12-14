import { describe, expect, it } from 'vitest';
import { createClearance, createKelid, createRisk, memoryStore } from '../src/index.js';
import type { KelidProof } from '../src/index.js';
import { fakeClock, knownPuzzle, SECRET, solve } from './support.js';

async function setup() {
  const clock = fakeClock();
  const store = memoryStore({ clock });
  const kelid = createKelid({
    secret: SECRET,
    store,
    clock,
    puzzleSource: knownPuzzle,
    pow: false,
  });
  return { clock, store, kelid };
}

describe('regression: corrupted challenge records are refused, never trusted or thrown', () => {
  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
    'a prototype-key level (%s) is tampered, not a pass',
    async (level) => {
      const { clock, store, kelid } = await setup();
      const challenge = await kelid.challenge({ action: 'login', type: 'slider' });
      const key = `challenge:${challenge.id}`;
      const record = JSON.parse((await store.get(key)) ?? '{}') as Record<string, unknown>;
      // The hostile record has no puzzle at all: with the old check it verified as `ok`.
      await store.set(key, JSON.stringify({ ...record, level, puzzle: null, puzzleMac: null }), 60);
      clock.advance(2000);
      const events: string[] = [];
      const guarded = createKelid({
        secret: SECRET,
        store,
        clock,
        puzzleSource: knownPuzzle,
        pow: false,
        onEvent: (e) => e.event === 'verify' && events.push(e.outcome),
      });
      const verdict = await guarded.verify(await solve(challenge), { action: 'login' });
      expect(verdict).toEqual({ ok: false, reason: 'invalid' });
      expect(events).toEqual(['tampered']);
    },
  );

  it.each(['null', '42', '"text"', '[]', 'true'])(
    'a stored record that is %s is refused like any corrupted record',
    async (text) => {
      const { clock, store, kelid } = await setup();
      const challenge = await kelid.challenge({ action: 'login', type: 'slider' });
      await store.set(`challenge:${challenge.id}`, text, 60);
      clock.advance(2000);
      await expect(kelid.verify(await solve(challenge), { action: 'login' })).resolves.toEqual({
        ok: false,
        reason: 'invalid',
      });
    },
  );
});

describe('regression: clearance budget is per grant, even within one millisecond', () => {
  const scope = { action: 'send-sms', ip: '203.0.113.5', deviceId: 'dev-1' };
  const assessment = { score: 0, underAttack: false, reasons: [], degraded: false };

  async function proofs(count: number) {
    const { clock, store, kelid } = await setup();
    const challenges = await Promise.all(
      Array.from({ length: count }, () => kelid.challenge({ action: 'send-sms', type: 'slider' })),
    );
    clock.advance(2000);
    const out: KelidProof[] = [];
    // All verified at the same clock value: the grants share one millisecond.
    for (const challenge of challenges) {
      const verdict = await kelid.verify(await solve(challenge), { action: 'send-sms' });
      if (!verdict.ok) throw new Error('setup failed');
      out.push(verdict.proof);
    }
    return { clock, store, proofs: out };
  }

  it('a regrant in the same millisecond starts a fresh budget', async () => {
    const { clock, store, proofs: list } = await proofs(2);
    const clearance = createClearance({ store, clock, costlyBudget: 3 });
    expect(await clearance.grant(list[0]!, scope, assessment, 1)).toBe(true);
    expect(await clearance.check(scope, assessment, 1)).toBe(true);
    expect(await clearance.check(scope, assessment, 1)).toBe(true);
    expect(await clearance.check(scope, assessment, 1)).toBe(false); // used up, record deleted
    // Same millisecond: a budget keyed by the grant time alone would still be exhausted.
    expect(await clearance.grant(list[1]!, scope, assessment, 1)).toBe(true);
    expect(await clearance.check(scope, assessment, 1)).toBe(true);
    expect(await clearance.check(scope, assessment, 1)).toBe(true);
    expect(await clearance.check(scope, assessment, 1)).toBe(false);
  });

  it('still honours records written before the generation existed', async () => {
    const { clock, store, proofs: list } = await proofs(1);
    const writes: [string, string][] = [];
    const spy = {
      ...store,
      set: async (k: string, v: string, t: number, o?: { nx?: boolean }) => {
        writes.push([k, v]);
        return store.set(k, v, t, o);
      },
    };
    const clearance = createClearance({ store: spy, clock, costlyBudget: 3 });
    expect(await clearance.grant(list[0]!, scope, assessment, 0)).toBe(true);
    const [key, value] = writes.find(([, v]) => v.includes('grantedAtMs'))!;
    const legacy = JSON.parse(value) as Record<string, unknown>;
    delete legacy.gen;
    await store.set(key, JSON.stringify(legacy), 600);
    for (let i = 0; i < 3; i += 1) expect(await clearance.check(scope, assessment, 1)).toBe(true);
    expect(await clearance.check(scope, assessment, 1)).toBe(false);
  });
});

describe('regression: a corrupted cluster counter does not disable attack mode', () => {
  it('sums the valid buckets and reports the bad one', async () => {
    const clock = fakeClock();
    const store = memoryStore({ clock });
    const errors: unknown[] = [];
    const risk = createRisk({
      store,
      clock,
      onError: (e) => errors.push(e),
      config: { attackMode: { failuresThreshold: 3, windowMinutes: 3, scoreBoost: 30 } },
    });
    const minute = Math.floor(clock() / 60_000);
    await store.set(`risk:cluster:${minute}`, '3', 600);
    await store.set(`risk:cluster:${minute - 1}`, 'not-a-number', 600);
    expect(await risk.isUnderAttack()).toBe(true);
    const assessment = await risk.assess('login', { ip: '198.51.100.9' });
    expect(assessment.underAttack).toBe(true);
    expect(errors.length).toBeGreaterThan(0);
  });
});
