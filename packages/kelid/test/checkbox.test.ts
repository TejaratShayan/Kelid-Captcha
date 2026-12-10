import { describe, expect, it } from 'vitest';
import {
  createClearance,
  createGate,
  createKelid,
  createRisk,
  handleChallengeRequest,
  KelidGateError,
  KelidProof,
  memoryStore,
  parseSolution,
  solvePow,
  type DeepPartial,
  type GateRequest,
  type KelidChallenge,
  type KelidSolution,
  type RiskConfig,
} from '../src/index.js';
import { fakeClock, knownPuzzle, SECRET, solve } from './support.js';
import { humanDrag, linearScript } from './trace-fixtures.js';

const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
const OTHER_BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) Safari/605.1.15 Version/17.5';

function world(
  options: { checkbox?: boolean; risk?: DeepPartial<RiskConfig>; ttlSeconds?: number } = {},
) {
  const clock = fakeClock();
  const store = memoryStore({ clock });
  const kelid = createKelid({
    secret: SECRET,
    store,
    clock,
    puzzleSource: knownPuzzle,
    pow: { difficulty: 300 },
    ...(options.checkbox !== false && { checkbox: true }),
    ...(options.ttlSeconds !== undefined && { ttlSeconds: options.ttlSeconds }),
  });
  const errors: unknown[] = [];
  const risk = createRisk({
    store,
    clock,
    onError: (e) => errors.push(e),
    ...(options.risk !== undefined && { config: options.risk }),
  });
  const clearance = createClearance({ store, risk, clock });
  const gate = createGate({ kelid, risk, store, clearance, clock, onError: (e) => errors.push(e) });
  const request = (over: Partial<GateRequest> = {}): GateRequest => ({
    action: 'login',
    keys: { ip: '203.0.113.7', account: 'alice', subject: 'alice' },
    signals: { deviceId: 'dev-alice', jsOk: true, fillTimeMs: 4000 },
    userAgent: BROWSER,
    ...over,
  });
  /** A checkbox challenge the way the browser requests it. */
  const challengeFor = (req: GateRequest, level: 'checkbox' | 'captcha' = 'checkbox') =>
    gate.challenge({
      action: req.action,
      ip: req.keys.ip,
      deviceId: req.signals?.deviceId,
      userAgent: req.userAgent,
      level,
    });
  return { clock, store, kelid, risk, clearance, gate, errors, request, challengeFor };
}

let seed = 100;

/** What a person who moved the mouse to the box and clicked it sends (a fresh trace every time). */
function pointerAnswer(
  overrides: Partial<KelidSolution> = {},
): Omit<KelidSolution, 'id' | 'powNumber'> {
  seed += 1;
  const trace = humanDrag(8, 140, { seed, y: 28, durationMs: 700 });
  const last = trace[trace.length - 1] as { x: number; y: number };
  return {
    type: 'checkbox',
    input: 'pointer',
    click: { x: last.x, y: last.y },
    box: { width: 300, height: 56 },
    elapsedMs: 2500,
    trace,
    ...overrides,
  };
}

const keyboardAnswer = (): Omit<KelidSolution, 'id' | 'powNumber'> => ({
  type: 'checkbox',
  input: 'keyboard',
  click: { x: 150, y: 28 },
  box: { width: 300, height: 56 },
  elapsedMs: 2500,
});

function solveCheckbox(
  challenge: KelidChallenge,
  answer: Omit<KelidSolution, 'id' | 'powNumber'> = pointerAnswer(),
  overrides: Partial<KelidSolution> = {},
): KelidSolution {
  return {
    id: challenge.id,
    powNumber: challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0),
    ...answer,
    ...overrides,
  };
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

/** A score of 55: in the checkbox band (45 to 59) with the defaults. */
const ELEVATED = { deviceId: 'dev-alice', fillTimeMs: 100 };

describe('checkbox challenge', () => {
  it('is proof of work and a click, with no puzzle and an HMAC-bound pow', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    expect(challenge.level).toBe('checkbox');
    expect(challenge.id).toMatch(/^[0-9a-f]{32}$/);
    expect(challenge.pow?.signature).toMatch(/^[0-9a-f]{64}$/);
    expect(challenge.type).toBeUndefined();
    expect(challenge.image).toBeUndefined();
    expect(Date.parse(challenge.expiresAt) - Date.parse(challenge.issuedAt)).toBe(120_000);
  });

  it('exists only when enabled (and needs proof of work)', async () => {
    const w = world({ checkbox: false });
    expect(w.kelid.checkboxEnabled).toBe(false);
    await expect(w.kelid.challenge({ action: 'login', level: 'checkbox' })).rejects.toMatchObject({
      code: 'config',
    });
    expect(() =>
      createKelid({ secret: SECRET, store: memoryStore(), checkbox: true, pow: false }),
    ).toThrow(/proof of work/);
    expect(() =>
      createKelid({ secret: SECRET, store: memoryStore(), checkbox: { minElapsedMs: -1 } }),
    ).toThrow(/minElapsedMs/);
  });
});

describe('kelid.verify of a checkbox', () => {
  const verifyContext = { action: 'login', required: 'checkbox' } as const;

  it('passes a human-like pointer approach and proves level "checkbox"', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    const verdict = await w.kelid.verify(solveCheckbox(challenge), verifyContext);
    expect(verdict.ok).toBe(true);
    if (!verdict.ok) return;
    expect(verdict.proof).toBeInstanceOf(KelidProof);
    expect(verdict.proof).toMatchObject({ level: 'checkbox', action: 'login', input: 'pointer' });
  });

  it('passes a keyboard activation (nothing to analyse) and a touch tap', async () => {
    const w = world();
    for (const input of ['keyboard', 'touch'] as const) {
      const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
      w.clock.advance(3000);
      const verdict = await w.kelid.verify(
        solveCheckbox(challenge, { ...keyboardAnswer(), input }),
        verifyContext,
      );
      expect(verdict.ok).toBe(true);
      if (verdict.ok) expect(verdict.proof.input).toBe(input);
    }
  });

  it('answers a click that came too fast with escalate, never with a pass', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(300);
    const fast = solveCheckbox(challenge, pointerAnswer({ elapsedMs: 250 }));
    expect(await w.kelid.verify(fast, verifyContext)).toEqual({ ok: false, reason: 'escalate' });

    // Fast by the server's own clock, whatever the client claims.
    const second = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(100);
    expect(
      await w.kelid.verify(solveCheckbox(second, pointerAnswer({ elapsedMs: 900 })), verifyContext),
    ).toEqual({
      ok: false,
      reason: 'escalate',
    });
  });

  it('honours a configured minimum', async () => {
    const clock = fakeClock();
    const kelid = createKelid({
      secret: SECRET,
      store: memoryStore({ clock }),
      clock,
      pow: { difficulty: 100 },
      checkbox: { minElapsedMs: 3000 },
    });
    const challenge = await kelid.challenge({ action: 'login', level: 'checkbox' });
    clock.advance(2800);
    const verdict = await kelid.verify(
      solveCheckbox(challenge, pointerAnswer({ elapsedMs: 2700 })),
      {
        action: 'login',
        required: 'checkbox',
      },
    );
    expect(verdict).toEqual({ ok: false, reason: 'escalate' });
  });

  it('answers a synthetic straight-line approach with escalate', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    const trace = linearScript(8, 140, 20, 25).map((sample) => ({ ...sample, y: 28 }));
    const last = trace[trace.length - 1] as { x: number; y: number };
    const verdict = await w.kelid.verify(
      solveCheckbox(challenge, pointerAnswer({ trace, click: { x: last.x, y: last.y } })),
      verifyContext,
    );
    expect(verdict).toEqual({ ok: false, reason: 'escalate' });
  });

  it.each([
    ['no trace at all', { trace: undefined }],
    ['too few samples', { trace: humanDrag(8, 140, { seed: 3, durationMs: 700 }).slice(0, 5) }],
    [
      'an approach that does not end at the click',
      { click: { x: 250, y: 40 } as { x: number; y: number } },
    ],
  ])('escalates %s (pointer input)', async (_name, overrides) => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    const verdict = await w.kelid.verify(
      solveCheckbox(challenge, pointerAnswer(overrides as Partial<KelidSolution>)),
      verifyContext,
    );
    expect(verdict).toEqual({ ok: false, reason: 'escalate' });
  });

  it('refuses a replayed approach trace, also when the first use only escalated', async () => {
    const w = world();
    const answer = pointerAnswer();
    const first = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    expect((await w.kelid.verify(solveCheckbox(first, answer), verifyContext)).ok).toBe(true);
    const second = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    expect(await w.kelid.verify(solveCheckbox(second, answer), verifyContext)).toEqual({
      ok: false,
      reason: 'invalid',
    });

    const burned = pointerAnswer({ elapsedMs: 100 });
    const third = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    expect(await w.kelid.verify(solveCheckbox(third, burned), verifyContext)).toEqual({
      ok: false,
      reason: 'escalate',
    });
    const fourth = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    expect(await w.kelid.verify(solveCheckbox(fourth, burned), verifyContext)).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('lets exactly one of many parallel submissions through', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    const solution = solveCheckbox(challenge);
    const verdicts = await Promise.all(
      Array.from({ length: 12 }, () => w.kelid.verify(solution, verifyContext)),
    );
    expect(verdicts.filter((v) => v.ok)).toHaveLength(1);
    for (const v of verdicts.filter((item) => !item.ok))
      expect(v).toMatchObject({ reason: 'expired' });
  });

  it('says expired once the challenge lapsed, and a one-time challenge cannot be reused', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(121_000);
    expect(await w.kelid.verify(solveCheckbox(challenge), verifyContext)).toEqual({
      ok: false,
      reason: 'expired',
    });
    const used = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    expect((await w.kelid.verify(solveCheckbox(used), verifyContext)).ok).toBe(true);
    expect(await w.kelid.verify(solveCheckbox(used), verifyContext)).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('refuses a wrong proof of work as invalid', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    const good = solveCheckbox(challenge);
    expect(
      await w.kelid.verify({ ...good, powNumber: good.powNumber === 0 ? 1 : 0 }, verifyContext),
    ).toEqual({ ok: false, reason: 'invalid' });
  });

  it('refuses impossible claims as invalid', async () => {
    const w = world();
    const cases: Partial<KelidSolution>[] = [
      { click: { x: 400, y: 20 } }, // outside the box
      { click: { x: 20, y: -3 } },
      { elapsedMs: 130_000 }, // longer than the challenge lives
      { elapsedMs: 60_000 }, // longer than the server saw
      { type: 'slider' }, // a puzzle answer for a checkbox
      { click: undefined }, // missing fields
      { box: undefined },
      { elapsedMs: undefined },
      { input: undefined },
    ];
    for (const overrides of cases) {
      const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
      w.clock.advance(3000);
      const verdict = await w.kelid.verify(
        solveCheckbox(challenge, pointerAnswer(), overrides),
        verifyContext,
      );
      expect(verdict, JSON.stringify(overrides)).toEqual({ ok: false, reason: 'invalid' });
    }
  });

  it('a checkbox solution never satisfies a puzzle requirement, a puzzle satisfies a checkbox one', async () => {
    const w = world();
    const box = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    expect(
      await w.kelid.verify(solveCheckbox(box), { action: 'login', required: 'captcha' }),
    ).toEqual({ ok: false, reason: 'invalid' });
    expect(await w.kelid.verify(solveCheckbox(box), { action: 'login' })).toMatchObject({
      ok: false,
    });

    const puzzle = await w.kelid.challenge({ action: 'login', type: 'slider' });
    w.clock.advance(3000);
    const verdict = await w.kelid.verify(await solve(puzzle), verifyContext);
    expect(verdict.ok).toBe(true);
    if (verdict.ok) expect(verdict.proof.level).toBe('captcha');
  });

  it('a solution for another action or binding is expired, never judged', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({
      action: 'login',
      level: 'checkbox',
      bindTo: 'dev:a',
    });
    w.clock.advance(3000);
    expect(
      await w.kelid.verify(solveCheckbox(challenge), { ...verifyContext, bindTo: 'dev:b' }),
    ).toEqual({ ok: false, reason: 'expired' });
  });

  it('escalates when the soft context changed (network, user agent), only for known parts', async () => {
    const w = world();
    const issue = () =>
      w.kelid.challenge({ action: 'login', level: 'checkbox', softContext: ['net-a', 'agent-a'] });
    const check = async (softContext: string[] | undefined) => {
      const challenge = await issue();
      w.clock.advance(3000);
      return w.kelid.verify(solveCheckbox(challenge), { ...verifyContext, softContext });
    };
    expect((await check(['net-a', 'agent-a'])).ok).toBe(true);
    expect(await check(['net-b', 'agent-a'])).toEqual({ ok: false, reason: 'escalate' });
    expect(await check(['net-a', 'agent-b'])).toEqual({ ok: false, reason: 'escalate' });
    expect(await check(undefined)).toEqual({ ok: false, reason: 'escalate' });
  });
});

describe('parseSolution for the checkbox (trust boundary)', () => {
  const base = { id: 'a'.repeat(32), powNumber: 0, ...keyboardAnswer() };

  it('accepts a well-formed payload', () => {
    expect(parseSolution(base)).toMatchObject({
      type: 'checkbox',
      input: 'keyboard',
      click: { x: 150, y: 28 },
      box: { width: 300, height: 56 },
      elapsedMs: 2500,
    });
    expect(parseSolution({ ...base, input: 'touch' })?.input).toBe('touch');
  });

  it.each([
    ['NaN click', { click: { x: Number.NaN, y: 1 } }],
    ['infinite click', { click: { x: Infinity, y: 1 } }],
    ['click as array', { click: [1, 2] }],
    ['click without y', { click: { x: 1 } }],
    ['string coordinates', { click: { x: '1', y: '2' } }],
    ['NaN elapsed', { elapsedMs: Number.NaN }],
    ['negative elapsed', { elapsedMs: -1 }],
    ['huge elapsed', { elapsedMs: 1e12 }],
    ['tiny box', { box: { width: 2, height: 56 } }],
    ['huge box', { box: { width: 5000, height: 56 } }],
    ['NaN box', { box: { width: Number.NaN, height: 56 } }],
    ['box as number', { box: 5 }],
    ['unknown input', { input: 'gamepad' }],
    ['unknown type', { type: 'checkbox2' }],
    ['401 trace samples', { trace: Array.from({ length: 401 }, (_, t) => ({ t, x: 1, y: 1 })) }],
    ['NaN in trace', { trace: [{ t: 0, x: Number.NaN, y: 1 }] }],
    ['trace not an array', { trace: 'abc' }],
  ])('rejects %s', (_name, overrides) => {
    expect(parseSolution({ ...base, ...overrides })).toBeUndefined();
  });

  it('does not consume the challenge for a payload that fails parsing', async () => {
    const w = world();
    const challenge = await w.kelid.challenge({ action: 'login', level: 'checkbox' });
    w.clock.advance(3000);
    const broken = solveCheckbox(challenge, pointerAnswer(), { click: { x: Number.NaN, y: 1 } });
    expect(await w.kelid.verify(broken, { action: 'login', required: 'checkbox' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(
      (await w.kelid.verify(solveCheckbox(challenge), { action: 'login', required: 'checkbox' }))
        .ok,
    ).toBe(true);
  });
});

describe('gate: the checkbox level', () => {
  it('is used for minLevel "checkbox" and passes a human pointer click, without any clearance', async () => {
    const w = world();
    const req = w.request({ minLevel: 'checkbox' });
    const required = await refusal(w.gate.enforce(req));
    expect(required.details).toMatchObject({ level: 'checkbox', action: 'login' });
    expect(required.details.reason).toBeUndefined();

    const challenge = await w.challengeFor(req);
    expect(challenge.level).toBe('checkbox');
    w.clock.advance(3000);
    const result = await w.gate.enforce({ ...req, solution: solveCheckbox(challenge) });
    expect(result).toMatchObject({ level: 'checkbox', cleared: false });

    // A checkbox earned no clearance: a puzzle is still required where one is.
    const strict = w.request({ minLevel: 'captcha' });
    expect((await refusal(w.gate.enforce(strict))).details.level).toBe('captcha');
    // ... and a checkbox pass is not a puzzle pass.
    const again = await w.challengeFor(req);
    w.clock.advance(3000);
    const wrongLevel = await refusal(w.gate.enforce({ ...strict, solution: solveCheckbox(again) }));
    expect(wrongLevel.details).toMatchObject({ level: 'captcha', reason: 'invalid' });
  });

  it('accepts a keyboard pass at low risk', async () => {
    const w = world();
    const req = w.request({ minLevel: 'checkbox' });
    const challenge = await w.challengeFor(req);
    w.clock.advance(3000);
    const result = await w.gate.enforce({
      ...req,
      solution: solveCheckbox(challenge, keyboardAnswer()),
    });
    expect(result.level).toBe('checkbox');
  });

  it('asks for the checkbox in the score band 45 to 59, the pow below and the puzzle above', async () => {
    const w = world();
    const at = (signals: GateRequest['signals']) => w.gate.enforce(w.request({ signals }));
    expect((await refusal(at(ELEVATED))).details.level).toBe('checkbox');
    // 25 (fast fill) alone is below the pow band, 25 + 30 (no js) is the checkbox band.
    expect(await at({ deviceId: 'dev-x', jsOk: true, fillTimeMs: 100 })).toMatchObject({
      level: 'allow',
    });
    // 30 (no js) is the pow band.
    expect((await refusal(at({ deviceId: 'dev-y', fillTimeMs: 4000 }))).details.level).toBe('pow');
    // 60 (untrusted) is the puzzle band.
    expect(
      (await refusal(at({ deviceId: 'dev-z', jsOk: true, fillTimeMs: 4000, untrusted: true })))
        .details.level,
    ).toBe('captcha');
  });

  it('keeps the old behaviour when the checkbox is not enabled', async () => {
    const w = world({ checkbox: false });
    expect((await refusal(w.gate.enforce(w.request({ signals: ELEVATED })))).details.level).toBe(
      'pow',
    );
    // minLevel "checkbox" falls back to the stricter puzzle.
    expect((await refusal(w.gate.enforce(w.request({ minLevel: 'checkbox' })))).details.level).toBe(
      'captcha',
    );
    await expect(w.challengeFor(w.request(), 'checkbox')).rejects.toMatchObject({ code: 'config' });
  });

  it('refuses a checkbox threshold outside the pow and captcha bands', () => {
    expect(() => world({ risk: { checkbox: { threshold: 70 } } })).toThrow(/checkbox\.threshold/);
    expect(() => world({ risk: { checkbox: { threshold: 20 } } })).toThrow(/checkbox\.threshold/);
    expect(() => world({ checkbox: false, risk: { checkbox: { threshold: 70 } } })).not.toThrow();
  });

  describe('escalation', () => {
    const escalationOf = async (
      w: ReturnType<typeof world>,
      req: GateRequest,
      answer: ReturnType<typeof pointerAnswer>,
    ) => {
      const challenge = await w.challengeFor(req);
      w.clock.advance(3000);
      return refusal(w.gate.enforce({ ...req, solution: solveCheckbox(challenge, answer) }));
    };

    it('answers a too fast click with the puzzle level, with no reason and no failure counted', async () => {
      const w = world();
      const req = w.request({ minLevel: 'checkbox' });
      const challenge = await w.challengeFor(req);
      w.clock.advance(200);
      const error = await refusal(
        w.gate.enforce({
          ...req,
          solution: solveCheckbox(challenge, pointerAnswer({ elapsedMs: 150 })),
        }),
      );
      expect(error.status).toBe(403);
      expect(error.body).toEqual({
        error: 'challenge_required',
        level: 'captcha',
        action: 'login',
      });
      expect(await w.risk.failuresSince(req.keys, { signals: req.signals }, 0)).toBe(0);
    });

    it('answers a synthetic approach with the puzzle level, and the puzzle then passes', async () => {
      const w = world();
      const req = w.request({ minLevel: 'checkbox' });
      const trace = linearScript(8, 140, 20, 25).map((sample) => ({ ...sample, y: 28 }));
      const last = trace[trace.length - 1] as { x: number; y: number };
      const error = await escalationOf(
        w,
        req,
        pointerAnswer({ trace, click: { x: last.x, y: last.y } }),
      );
      expect(error.details).toEqual({ level: 'captcha', action: 'login' });

      // The same widget now gets a puzzle; solving it satisfies the checkbox requirement.
      const puzzle = await w.challengeFor(req, 'captcha');
      expect(puzzle.level).toBe('captcha');
      w.clock.advance(5000);
      expect(await w.gate.enforce({ ...req, solution: await solve(puzzle) })).toMatchObject({
        level: 'checkbox',
      });
    });

    it('does not let an unobserved (keyboard, touch) pass through while the score is high', async () => {
      const w = world();
      const req = w.request({ signals: ELEVATED });
      const error = await escalationOf(w, req, keyboardAnswer());
      expect(error.details).toEqual({ level: 'captcha', action: 'login' });
      // A pointer approach at the same score is fine.
      const challenge = await w.challengeFor(req);
      w.clock.advance(3000);
      expect((await w.gate.enforce({ ...req, solution: solveCheckbox(challenge) })).level).toBe(
        'checkbox',
      );
    });

    it('escalates an untrusted signal', async () => {
      const w = world({ risk: { signals: { untrusted: 5 } } });
      const req = w.request({
        minLevel: 'checkbox',
        signals: { deviceId: 'dev-alice', jsOk: true, fillTimeMs: 4000, untrusted: true },
      });
      expect((await escalationOf(w, req, pointerAnswer())).details.level).toBe('captcha');
    });

    it('escalates a webdriver signal on a minLevel checkbox route', async () => {
      const w = world();
      const req = w.request({
        minLevel: 'checkbox',
        signals: { deviceId: 'dev-alice', jsOk: true, fillTimeMs: 4000, webdriver: true },
      });
      expect((await escalationOf(w, req, pointerAnswer())).details.level).toBe('captcha');
    });

    it('escalates stealth tampering or hidden-tab activation on a checkbox route', async () => {
      const w = world({ risk: { signals: { tampered: 5 } } });
      const tamperedReq = w.request({
        minLevel: 'checkbox',
        signals: { deviceId: 'dev-alice', jsOk: true, fillTimeMs: 4000, tampered: true },
      });
      expect((await escalationOf(w, tamperedReq, pointerAnswer())).details.level).toBe('captcha');

      const hiddenReq = w.request({
        minLevel: 'checkbox',
        signals: { deviceId: 'dev-bob', jsOk: true, fillTimeMs: 4000, hidden: true },
      });
      expect((await escalationOf(w, hiddenReq, pointerAnswer())).details.level).toBe('captcha');
    });

    it('escalates while the deployment is under attack', async () => {
      const w = world({ risk: { attackMode: { failuresThreshold: 2, scoreBoost: 1 } } });
      const req = w.request({ minLevel: 'checkbox' });
      const challenge = await w.challengeFor(req);
      w.clock.advance(3000);
      const solution = solveCheckbox(challenge);
      // Two failures anywhere in the deployment switch attack mode on.
      for (const ip of ['198.51.100.1', '198.51.100.2']) {
        await w.risk.recordOutcome('login', { ip, account: ip }, 'failure');
      }
      expect((await refusal(w.gate.enforce({ ...req, solution }))).details).toEqual({
        level: 'captcha',
        action: 'login',
      });
    });

    it('escalates when the address prefix or the user agent changed, not for a neighbour address', async () => {
      const w = world();
      const req = w.request({ minLevel: 'checkbox' });
      const run = async (over: Partial<GateRequest>) => {
        const challenge = await w.challengeFor(req);
        w.clock.advance(3000);
        // The device stays; a fresh account name per run keeps the counters apart.
        return w.gate.enforce({ ...req, ...over, solution: solveCheckbox(challenge) });
      };
      expect((await run({ keys: { ...req.keys, ip: '203.0.113.200' } })).level).toBe('checkbox');
      expect((await refusal(run({ userAgent: OTHER_BROWSER }))).details.level).toBe('captcha');
      expect(
        (await refusal(run({ keys: { ...req.keys, ip: '198.51.100.5' } }))).details.level,
      ).toBe('captcha');
    });

    it('limits escalations: after 3 in 15 minutes a checkbox request is a puzzle straight away', async () => {
      const w = world();
      const req = w.request({ minLevel: 'checkbox' });
      for (let i = 0; i < 3; i += 1) {
        const challenge = await w.challengeFor(req);
        expect(challenge.level).toBe('checkbox');
        w.clock.advance(300);
        const error = await refusal(
          w.gate.enforce({
            ...req,
            solution: solveCheckbox(challenge, pointerAnswer({ elapsedMs: 100 })),
          }),
        );
        expect(error.details.level).toBe('captcha');
      }
      const direct = await w.challengeFor(req);
      expect(direct.level).toBe('captcha');
      expect(direct.type).toBeDefined();
      // The gate no longer even asks for a checkbox.
      expect((await refusal(w.gate.enforce(req))).details.level).toBe('captcha');
      // The puzzle still satisfies the requirement.
      w.clock.advance(5000);
      expect((await w.gate.enforce({ ...req, solution: await solve(direct) })).level).toBe(
        'checkbox',
      );

      // Per device and per address: another device on the same address is limited by the address.
      const other = await w.challengeFor(
        w.request({ signals: { deviceId: 'dev-bob', jsOk: true } }),
      );
      expect(other.level).toBe('captcha');
      // The window passes.
      w.clock.advance(16 * 60_000);
      expect((await w.challengeFor(req)).level).toBe('checkbox');
    });
  });

  describe('failures', () => {
    it('counts a bad proof of work and a replay as failures, an expired one not', async () => {
      const w = world();
      const req = w.request({ minLevel: 'checkbox' });
      const bad = await w.challengeFor(req);
      w.clock.advance(3000);
      const good = solveCheckbox(bad);
      const invalid = await refusal(
        w.gate.enforce({ ...req, solution: { ...good, powNumber: good.powNumber === 0 ? 1 : 0 } }),
      );
      expect(invalid.details).toMatchObject({ level: 'checkbox', reason: 'invalid' });
      expect(await w.risk.failuresSince(req.keys, { signals: req.signals }, 0)).toBe(1);

      const stale = await w.challengeFor(req);
      w.clock.advance(200_000);
      const lapsed = await refusal(w.gate.enforce({ ...req, solution: solveCheckbox(stale) }));
      expect(lapsed.details.reason).toBe('expired');
      expect(await w.risk.failuresSince(req.keys, { signals: req.signals }, 0)).toBe(1);

      const answer = pointerAnswer();
      const first = await w.challengeFor(req);
      w.clock.advance(3000);
      await w.gate.enforce({ ...req, solution: solveCheckbox(first, answer) });
      const replayed = await w.challengeFor(req);
      w.clock.advance(3000);
      expect(
        (await refusal(w.gate.enforce({ ...req, solution: solveCheckbox(replayed, answer) })))
          .details.reason,
      ).toBe('invalid');
      expect(await w.risk.failuresSince(req.keys, { signals: req.signals }, 0)).toBe(2);
    });

    it('lets exactly one of many parallel gate submissions through', async () => {
      const w = world();
      const req = w.request({ minLevel: 'checkbox' });
      const challenge = await w.challengeFor(req);
      w.clock.advance(3000);
      const solution = solveCheckbox(challenge);
      const results = await Promise.allSettled(
        Array.from({ length: 15 }, () => w.gate.enforce({ ...req, solution })),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });

    it('rejects malformed payloads with a plain invalid', async () => {
      for (const solution of [
        {},
        null,
        'x',
        { id: 'a'.repeat(32), powNumber: Number.NaN },
        { id: 'a'.repeat(32), powNumber: 0, click: { x: Number.NaN, y: 1 } },
        {
          id: 'a'.repeat(32),
          powNumber: 0,
          trace: Array.from({ length: 5000 }, () => ({ t: 1, x: 1, y: 1 })),
        },
      ]) {
        // A fresh gate each time: repeated failures would end in a block.
        const w = world();
        const error = await refusal(
          w.gate.enforce({ ...w.request({ minLevel: 'checkbox' }), solution }),
        );
        expect(error.details.reason).toBe('invalid');
      }
    });
  });

  it('scales the proof of work of a checkbox with the failures of the client', async () => {
    const w = world();
    const req = w.request({ minLevel: 'checkbox' });
    const base = await w.challengeFor(req);
    expect(base.pow?.maxNumber).toBe(300);
    for (let i = 0; i < 4; i += 1) await w.gate.recordOutcome(req, 'failure');
    const harder = await w.challengeFor(req);
    expect(harder.pow?.maxNumber).toBeGreaterThan(300);
  });

  it('a clearance from a solved puzzle waives the checkbox, and nothing else does', async () => {
    const w = world();
    const puzzleReq = w.request({ minLevel: 'captcha' });
    const puzzle = await w.challengeFor(puzzleReq, 'captcha');
    w.clock.advance(5000);
    expect((await w.gate.enforce({ ...puzzleReq, solution: await solve(puzzle) })).cleared).toBe(
      false,
    );
    const result = await w.gate.enforce(w.request({ minLevel: 'checkbox' }));
    expect(result).toMatchObject({ level: 'checkbox', cleared: true });
  });
});

describe('gate.passOutOfBand', () => {
  const oob = (
    w: ReturnType<typeof world>,
    over: Partial<Parameters<typeof w.gate.passOutOfBand>[0]> = {},
  ) =>
    w.gate.passOutOfBand({
      action: 'login',
      keys: { ip: '203.0.113.7', account: 'alice' },
      signals: { deviceId: 'dev-alice' },
      ...over,
    });

  it('returns a proof equal to a checkbox pass and lets exactly one enforce through', async () => {
    const w = world();
    const proof = await oob(w);
    expect(proof).toBeInstanceOf(KelidProof);
    expect(proof).toMatchObject({ level: 'checkbox', action: 'login', accessible: false });

    const req = w.request({ minLevel: 'checkbox' });
    expect(await w.gate.enforce(req)).toMatchObject({ level: 'checkbox', cleared: false });
    // Single use.
    expect((await refusal(w.gate.enforce(req))).details.level).toBe('checkbox');
  });

  it('also covers the pow level, but never a puzzle level', async () => {
    const w = world();
    await oob(w);
    expect(
      (await w.gate.enforce(w.request({ signals: { deviceId: 'dev-alice', fillTimeMs: 4000 } })))
        .level,
    ).toBe('pow');
    await oob(w);
    expect((await refusal(w.gate.enforce(w.request({ minLevel: 'captcha' })))).details.level).toBe(
      'captcha',
    );
    await oob(w);
    // 60 points: the puzzle band.
    const high = w.request({ signals: { deviceId: 'dev-alice', jsOk: true, untrusted: true } });
    expect((await refusal(w.gate.enforce(high))).details.level).toBe('captcha');
  });

  it('works only for the same action, device (or address) and account', async () => {
    const w = world();
    await oob(w);
    const base = w.request({ minLevel: 'checkbox' });
    const refused = [
      { action: 'signup' },
      { keys: { ...base.keys, account: 'bob' } },
      { keys: { ip: base.keys.ip } },
      { signals: { deviceId: 'dev-mallory', jsOk: true } },
    ];
    for (const over of refused) {
      expect(
        (await refusal(w.gate.enforce({ ...base, ...over }))).details.level,
        JSON.stringify(over),
      ).toBe('checkbox');
    }
    // The spelling of the account does not matter, the pass is still there for the real one.
    expect(
      (await w.gate.enforce({ ...base, keys: { ...base.keys, account: ' ALICE ' } })).level,
    ).toBe('checkbox');
  });

  it('binds to the address when there is no device id', async () => {
    const w = world();
    await oob(w, { signals: undefined });
    const base = w.request({ minLevel: 'checkbox', signals: { jsOk: true, fillTimeMs: 4000 } });
    expect(
      (await refusal(w.gate.enforce({ ...base, keys: { ...base.keys, ip: '198.51.100.9' } })))
        .details.level,
    ).toBe('checkbox');
    expect((await w.gate.enforce(base)).level).toBe('checkbox');
  });

  it('expires unused after a few minutes', async () => {
    const w = world();
    await oob(w);
    w.clock.advance(6 * 60_000);
    expect((await refusal(w.gate.enforce(w.request({ minLevel: 'checkbox' })))).details.level).toBe(
      'checkbox',
    );
  });

  it('is limited to 3 per hour per account and per address', async () => {
    const w = world();
    for (let i = 0; i < 3; i += 1)
      await oob(w, { keys: { ip: `203.0.113.${i}`, account: 'alice' } });
    const limited = await refusal(oob(w, { keys: { ip: '203.0.113.50', account: 'Alice ' } }));
    expect(limited.code).toBe('rate_limited');
    expect(limited.status).toBe(429);
    expect(limited.retryAfterSeconds).toBeGreaterThan(0);

    // The address limit counts across accounts.
    for (let i = 0; i < 3; i += 1)
      await oob(w, { keys: { ip: '198.51.100.1', account: `user${i}` } });
    expect((await refusal(oob(w, { keys: { ip: '198.51.100.1', account: 'user9' } }))).code).toBe(
      'rate_limited',
    );

    // An hour later both are free again.
    w.clock.advance(3_601_000);
    await oob(w);
    await oob(w, { keys: { ip: '198.51.100.1', account: 'user9' } });
  });

  it('refuses a call without an action, an address or an account', async () => {
    const w = world();
    for (const request of [
      { action: '', keys: { ip: '1.1.1.1', account: 'a' } },
      { action: 'login', keys: { ip: '', account: 'a' } },
      { action: 'login', keys: { ip: '1.1.1.1', account: '  ' } },
      { action: 'login', keys: { ip: '1.1.1.1' } },
      { action: 'login' },
    ]) {
      await expect(w.gate.passOutOfBand(request as never)).rejects.toMatchObject({
        code: 'config',
      });
    }
  });

  it('works without the checkbox enabled (pow level)', async () => {
    const w = world({ checkbox: false });
    await oob(w);
    const req = w.request({ signals: { deviceId: 'dev-alice', fillTimeMs: 4000 } });
    expect((await w.gate.enforce(req)).level).toBe('pow');
  });
});

describe('HTTP helper', () => {
  it('accepts level "checkbox" and rejects it when the checkbox is off', async () => {
    const w = world();
    const ok = await handleChallengeRequest(
      w.gate,
      { action: 'login', level: 'checkbox', deviceId: 'dev-alice' },
      { ip: '203.0.113.7', userAgent: BROWSER },
    );
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ level: 'checkbox' });
    expect((ok.body as KelidChallenge).pow).toBeDefined();

    const off = world({ checkbox: false });
    const refused = await handleChallengeRequest(
      off.gate,
      { action: 'login', level: 'checkbox' },
      { ip: '203.0.113.7' },
    );
    expect(refused.status).toBe(400);
    const unknown = await handleChallengeRequest(
      w.gate,
      { action: 'login', level: 'robot' },
      { ip: '203.0.113.7' },
    );
    expect(unknown.status).toBe(400);
  });
});
