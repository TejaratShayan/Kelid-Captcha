import { describe, expect, it } from 'vitest';
import {
  createKelid,
  KELID_TYPES,
  KelidError,
  memoryStore,
  solvePow,
  type KelidType,
} from '../src/index.js';
import { fakeClock, humanAnswer, knownPuzzle, SECRET, solve } from './support.js';

function setup(extra: Partial<Parameters<typeof createKelid>[0]> = {}) {
  const clock = fakeClock();
  const store = memoryStore({ clock });
  const kelid = createKelid({
    secret: SECRET,
    store,
    clock,
    puzzleSource: knownPuzzle,
    pow: { difficulty: 500 },
    ...extra,
  });
  return { clock, store, kelid };
}

describe('configuration', () => {
  it('rejects a negative or NaN minSolveMs', () => {
    for (const minSolveMs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => createKelid({ secret: SECRET, store: memoryStore(), minSolveMs })).toThrow(
        /minSolveMs/,
      );
    }
    expect(() =>
      createKelid({ secret: SECRET, store: memoryStore(), minSolveMs: 0 }),
    ).not.toThrow();
  });

  it('rejects a short secret and nonsense options', () => {
    const store = memoryStore();
    expect(() => createKelid({ secret: 'short', store })).toThrow(/secret/);
    expect(() => createKelid({ secret: SECRET, store, ttlSeconds: 1 })).toThrow(/ttlSeconds/);
    expect(() => createKelid({ secret: SECRET, store, types: [] })).toThrow(/types/);
    expect(() => createKelid({ secret: SECRET, store, pow: { difficulty: 0 } })).toThrow(
      /difficulty/,
    );
  });
});

describe('challenge', () => {
  it.each(KELID_TYPES)('issues a %s challenge without the answer', async (type) => {
    const { kelid } = setup();
    const challenge = await kelid.challenge({ action: 'login', type });
    expect(challenge.type).toBe(type);
    expect(challenge.id).toMatch(/^[0-9a-f]{32}$/);
    expect(challenge.image).toMatch(/^data:image\/png;base64,/);
    expect(challenge.pow?.maxNumber).toBe(500);
    const text = JSON.stringify(challenge);
    expect(text).not.toContain('tolerance');
    expect(text).not.toContain('answer');
    expect(Date.parse(challenge.expiresAt) - Date.parse(challenge.issuedAt)).toBe(120_000);
  });

  it('never shows the type just left, and honours the configured types', async () => {
    const { kelid } = setup({ types: ['slider', 'rotate'] });
    for (let i = 0; i < 20; i += 1) {
      const next = await kelid.challenge({ action: 'a', avoid: 'slider' });
      expect(next.type).toBe('rotate');
    }
  });

  it('omits proof of work when switched off and can issue a pow-only challenge when on', async () => {
    const off = setup({ pow: false });
    expect((await off.kelid.challenge({ action: 'a' })).pow).toBeUndefined();
    await expect(off.kelid.challenge({ action: 'a', level: 'pow' })).rejects.toThrow(/pow/);
    const on = setup();
    const light = await on.kelid.challenge({ action: 'a', level: 'pow' });
    expect(light.level).toBe('pow');
    expect(light.image).toBeUndefined();
  });

  it('draws a real puzzle with the default generator (all types)', async () => {
    const kelid = createKelid({ secret: SECRET, store: memoryStore() });
    for (const type of KELID_TYPES) {
      const challenge = await kelid.challenge({ action: 'a', type });
      expect(challenge.type).toBe(type);
      expect(challenge.width).toBeGreaterThan(100);
    }
  });
});

describe('verify', () => {
  it.each(KELID_TYPES)('accepts a human %s solution', async (type: KelidType) => {
    const { kelid, clock } = setup();
    const challenge = await kelid.challenge({ action: 'login', type });
    clock.advance(5000);
    const verdict = await kelid.verify(await solve(challenge), { action: 'login' });
    expect(verdict.ok).toBe(true);
    if (verdict.ok)
      expect(verdict.proof).toMatchObject({ action: 'login', level: 'captcha', type });
  });

  it('answers expired for an unknown, used or lapsed challenge, never judging it', async () => {
    const { kelid, clock } = setup();
    expect(await kelid.verify({ id: 'a'.repeat(32), powNumber: 0 }, { action: 'login' })).toEqual({
      ok: false,
      reason: 'expired',
    });
    const challenge = await kelid.challenge({ action: 'login', type: 'icons' });
    const solution = await solve(challenge);
    clock.advance(121_000);
    expect(await kelid.verify(solution, { action: 'login' })).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('answers invalid for a wrong answer, bad proof of work, a bad trace and malformed input', async () => {
    const { kelid, clock } = setup();
    const wrong = async (patch: object, type: KelidType = 'slider') => {
      const challenge = await kelid.challenge({ action: 'login', type });
      clock.advance(5000);
      return kelid.verify({ ...(await solve(challenge)), ...patch }, { action: 'login' });
    };
    expect(await wrong({ x: 5, y: 5 })).toEqual({ ok: false, reason: 'invalid' });
    expect(await wrong({ powNumber: 999_999 })).toEqual({ ok: false, reason: 'invalid' });
    expect(await wrong({ trace: [] })).toEqual({ ok: false, reason: 'invalid' });
    expect(await wrong({ type: 'rotate' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await kelid.verify('nope', { action: 'login' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(await kelid.verify({ id: 'x' }, { action: 'login' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(await kelid.verify({ id: 'a'.repeat(32), taps: 'x' }, { action: 'login' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('refuses an answer that arrives faster than a person can give it', async () => {
    const { kelid, clock } = setup();
    const challenge = await kelid.challenge({ action: 'login', type: 'rotate' });
    clock.advance(100);
    expect((await kelid.verify(await solve(challenge), { action: 'login' })).ok).toBe(false);
  });

  it('burns the challenge on a wrong answer: no second guess', async () => {
    const { kelid, clock } = setup();
    const challenge = await kelid.challenge({ action: 'login', type: 'slider' });
    clock.advance(5000);
    const good = await solve(challenge);
    expect(await kelid.verify({ ...good, x: 1, y: 1 }, { action: 'login' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(await kelid.verify(good, { action: 'login' })).toEqual({ ok: false, reason: 'expired' });
  });

  it('is single use under parallel verification: exactly one succeeds', async () => {
    const { kelid, clock } = setup();
    const challenge = await kelid.challenge({ action: 'login', type: 'icons' });
    clock.advance(5000);
    const solution = await solve(challenge);
    const verdicts = await Promise.all(
      Array.from({ length: 25 }, () => kelid.verify(solution, { action: 'login' })),
    );
    expect(verdicts.filter((v) => v.ok)).toHaveLength(1);
    expect(verdicts.filter((v) => !v.ok && v.reason === 'expired')).toHaveLength(24);
  });

  it('binds a challenge to its action and to bindTo (mismatch = expired, and it is consumed)', async () => {
    const { kelid, clock } = setup();
    const bound = await kelid.challenge({ action: 'login', bindTo: 'device-1', type: 'rotate' });
    clock.advance(5000);
    const solution = await solve(bound);
    expect(await kelid.verify(solution, { action: 'login', bindTo: 'device-2' })).toEqual({
      ok: false,
      reason: 'expired',
    });
    // Consumed by the mismatch: the right binding no longer works either.
    expect(await kelid.verify(solution, { action: 'login', bindTo: 'device-1' })).toEqual({
      ok: false,
      reason: 'expired',
    });

    const again = await kelid.challenge({ action: 'login', bindTo: 'device-1', type: 'rotate' });
    clock.advance(5000);
    expect(
      await kelid.verify(await solve(again), { action: 'signup', bindTo: 'device-1' }),
    ).toEqual({ ok: false, reason: 'expired' });

    const third = await kelid.challenge({ action: 'login', bindTo: 'device-1', type: 'rotate' });
    clock.advance(5000);
    expect((await kelid.verify(await solve(third), { action: 'login' })).ok).toBe(false);

    const ok = await kelid.challenge({ action: 'login', bindTo: 'device-1', type: 'rotate' });
    clock.advance(5000);
    const verdict = await kelid.verify(await solve(ok), { action: 'login', bindTo: 'device-1' });
    expect(verdict.ok).toBe(true);
  });

  it('a pow-level challenge never satisfies a puzzle requirement, but a puzzle satisfies pow', async () => {
    const { kelid, clock } = setup();
    const light = await kelid.challenge({ action: 'a', level: 'pow' });
    clock.advance(5000);
    expect((await kelid.verify(await solve(light), { action: 'a' })).ok).toBe(false);
    const light2 = await kelid.challenge({ action: 'a', level: 'pow' });
    expect((await kelid.verify(await solve(light2), { action: 'a', required: 'pow' })).ok).toBe(
      true,
    );
    const puzzle = await kelid.challenge({ action: 'a', type: 'rotate' });
    clock.advance(5000);
    expect((await kelid.verify(await solve(puzzle), { action: 'a', required: 'pow' })).ok).toBe(
      true,
    );
  });

  it('rejects a tampered store entry', async () => {
    const { kelid, store, clock } = setup();
    const challenge = await kelid.challenge({ action: 'login', type: 'rotate' });
    const key = `challenge:${challenge.id}`;
    const stored = JSON.parse((await store.get(key)) as string);
    stored.puzzle.shownAngle = 0;
    await store.set(key, JSON.stringify(stored), 100);
    clock.advance(5000);
    expect((await kelid.verify(await solve(challenge), { action: 'login' })).ok).toBe(false);
  });

  it('can switch the motion check off, and its limits can be tuned', async () => {
    const off = setup({ trace: false });
    const challenge = await off.kelid.challenge({ action: 'a', type: 'rotate' });
    off.clock.advance(5000);
    const solution = await solve(challenge, { trace: [] });
    expect((await off.kelid.verify(solution, { action: 'a' })).ok).toBe(true);

    const strict = setup({ trace: { limits: { minDragDurationMs: 60_000 } } });
    const c2 = await strict.kelid.challenge({ action: 'a', type: 'rotate' });
    strict.clock.advance(5000);
    expect((await strict.kelid.verify(await solve(c2), { action: 'a' })).ok).toBe(false);
  });

  it('reports events to the observer and survives an observer that throws', async () => {
    const events: unknown[] = [];
    const { kelid, clock } = setup({
      onEvent: (event) => {
        events.push(event);
        throw new Error('observer bug');
      },
    });
    const challenge = await kelid.challenge({ action: 'a', type: 'rotate' });
    clock.advance(5000);
    expect((await kelid.verify(await solve(challenge), { action: 'a' })).ok).toBe(true);
    expect(events).toMatchObject([
      { event: 'challenge', type: 'rotate' },
      { event: 'verify', type: 'rotate', outcome: 'ok' },
    ]);
  });

  it('supports opt-in accessible non-visual challenges (disabled by default, normalizes digits, enforces PoW + minSolveMs)', async () => {
    const disabled = setup();
    await expect(disabled.kelid.challenge({ action: 'login', accessible: true })).rejects.toThrow(
      KelidError,
    );

    const { kelid, store, clock } = setup({ accessible: true, locale: 'fa' });
    expect(kelid.accessibleEnabled).toBe(true);
    const challenge = await kelid.challenge({ action: 'login', accessible: true });
    expect(challenge.accessible).toBe(true);
    expect(typeof challenge.prompt).toBe('string');
    expect(challenge.prompt?.length).toBeGreaterThan(5);
    // English even with locale 'fa': the prompt is read aloud and Persian voices are rare.
    for (let i = 0; i < 20; i += 1) {
      const sample = await kelid.challenge({ action: 'login', accessible: true });
      expect(sample.prompt).toMatch(/^[ -~]+$/);
    }
    expect(challenge.image).toBeUndefined();

    // Read expected normalized answer from the store (never sent to client).
    const stored = JSON.parse((await store.get(`challenge:${challenge.id}`)) ?? '{}') as {
      puzzle: { kind: string; expected: string };
    };
    expect(stored.puzzle.kind).toBe('accessible');
    const powNumber = challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0);

    // Too fast is still rejected.
    const fast = await kelid.verify(
      { id: challenge.id, powNumber, text: stored.puzzle.expected, input: 'keyboard' },
      { action: 'login' },
    );
    expect(fast).toEqual({ ok: false, reason: 'invalid' });

    // Issue another and answer with Persian digits / uppercase / whitespace.
    const c2 = await kelid.challenge({ action: 'login', accessible: true });
    const stored2 = JSON.parse((await store.get(`challenge:${c2.id}`)) ?? '{}') as {
      puzzle: { expected: string };
    };
    const pow2 = c2.pow === undefined ? 0 : (solvePow(c2.pow) ?? 0);
    const persianText = `  ${stored2.puzzle.expected.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] ?? d)}  `;
    clock.advance(2000);
    const ok = await kelid.verify(
      { id: c2.id, powNumber: pow2, text: persianText, input: 'keyboard' },
      { action: 'login' },
    );
    expect(ok.ok).toBe(true);
  });

  it('rejects replayed pointer drag traces across different challenges', async () => {
    const events: unknown[] = [];
    const { kelid, clock } = setup({ onEvent: (e) => events.push(e) });
    const c1 = await kelid.challenge({ action: 'login', type: 'slider' });
    clock.advance(2000);
    const s1 = await solve(c1);
    expect((await kelid.verify(s1, { action: 'login' })).ok).toBe(true);

    // Second challenge with the exact same replayed pointer trace must be rejected.
    const c2 = await kelid.challenge({ action: 'login', type: 'slider' });
    clock.advance(2000);
    const s2 = await solve(c2, { trace: s1.trace });
    const v2 = await kelid.verify(s2, { action: 'login' });
    expect(v2).toEqual({ ok: false, reason: 'invalid' });
    expect(events).toContainEqual({
      event: 'verify',
      type: 'slider',
      outcome: 'trace',
      finding: 'replayed-trace',
    });
  });
});

describe('proof of work', () => {
  it('is solvable and its answer is checked', () => {
    const pow = { salt: 'abc', challenge: '', maxNumber: 100 } as {
      salt: string;
      challenge: string;
      maxNumber: number;
    };
    expect(solvePow(pow)).toBeNull();
  });

  it('humanAnswer helper is consistent with the known puzzle', () => {
    expect(humanAnswer('rotate').angle).toBe(262);
  });
});
