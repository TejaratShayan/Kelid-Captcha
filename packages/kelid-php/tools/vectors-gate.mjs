// Golden vectors for the gate and the HTTP helpers.
// Drives the REAL Node gate (packages/kelid/dist) with a memory store, a fixed clock, a fake
// `puzzleSource` with known answers (no drawing) and a seeded random source, through scripted and
// seeded-random sequences (enforce at every risk level, escalations, out-of-band, challenge
// issuance limits, accessible limits, costly budget, store outages, errors), and records every
// input and Node's output (status, code, body, headers, and every store call with its arguments)
// to tests/Fixtures/gate-vectors.json, replayed by tests/Gate/GateVectorsTest.php.
//
//   node packages/kelid-php/tools/vectors-gate.mjs      (needs `npm run build -w @tejaratshayan/kelid`)
//
// Determinism: `crypto.randomBytes` / `crypto.randomInt` are replaced by a mulberry32 stream that
// is re-seeded per scenario (tests/Support/FixedRandom.php is its twin), so challenge ids, salts and
// secret proof-of-work numbers are the same in PHP. Solutions are recorded concretely.
//
// Encoding: undefined is absent/null; a non-finite number is {"$n": "NaN" | "Infinity" | "-Infinity"}.
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---- seeded replacement of the crypto randomness used by the Node server ----
let rngState = 1;
const rand = () => {
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
crypto.randomBytes = (n) => Buffer.from(Array.from({ length: n }, () => Math.floor(rand() * 256)));
// One draw gives a uint32; the accessible challenge of the Node server asks for exactly that from
// `globalThis.crypto.getRandomValues` and reduces it with the same rejection rule.
const u32 = () => Math.floor(rand() * 4294967296);
const boundedInt = (min, maxExclusive) => {
  const span = maxExclusive - min;
  const limit = Math.floor(0x1_0000_0000 / span) * span;
  let value;
  do value = u32(); while (value >= limit);
  return min + (value % span);
};
crypto.randomInt = (a, b) => (b === undefined ? boundedInt(0, a) : boundedInt(a, b));
globalThis.crypto.getRandomValues = (buf) => {
  buf[0] = u32();
  return buf;
};
syncBuiltinESMExports();

const here = dirname(fileURLToPath(import.meta.url));
const dist = `file://${resolve(here, '../../kelid/dist')}`;
const node = await import(`${dist}/index.js`);
const {
  createKelid, createGate, createRisk, createClearance, memoryStore, solvePow, KelidGateError, KelidError,
  handleChallengeRequest, parseSignals, clientIp,
} = node;

// ---- script randomness (independent of the crypto stream) ----
let scriptState = 0x9a7e0001;
const srand = () => {
  scriptState = (scriptState + 0x6d2b79f5) >>> 0;
  let t = scriptState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const sint = (lo, hi) => lo + Math.floor(srand() * (hi - lo + 1));
const pick = (list) => list[sint(0, list.length - 1)];
const chance = (p) => srand() < p;

const T0 = 1_700_000_000_000;
const SECRET = 'test-secret-of-sufficient-length-000';
const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
const OTHER_BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) Safari/605.1.15 Version/17.5';

// ---- wire encoding ----
const wire = (value) => {
  if (value === undefined) return undefined;
  if (typeof value === 'number' && !Number.isFinite(value)) return { $n: String(value) };
  if (Array.isArray(value)) return value.map((v) => wire(v) ?? null);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, wire(v)]),
    );
  }
  return value;
};

// ---- traces (test/trace-fixtures.ts) and the answers of the known puzzles (test/support.ts) ----
const seeded = (seed) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
};
function humanDrag(fromX, toX, o = {}) {
  const rnd = seeded(o.seed ?? 7);
  const duration = o.durationMs ?? 900;
  const fromY = o.fromY ?? o.y ?? 80;
  const toY = o.toY ?? o.y ?? 80;
  const baseY = (p) => fromY + (toY - fromY) * p;
  const out = [];
  let t = 0;
  let wobble = 0;
  while (t < duration) {
    const tau = t / duration;
    const p = 10 * tau ** 3 - 15 * tau ** 4 + 6 * tau ** 5;
    wobble += (rnd() - 0.5) * 1.6;
    out.push({
      t: Math.round(t),
      x: Math.round((fromX + (toX - fromX) * p) * 10) / 10,
      y: Math.round((baseY(p) + wobble) * 10) / 10,
    });
    t += 14 + rnd() * 5;
  }
  out.push({ t: duration, x: toX, y: Math.round((baseY(1) + wobble) * 10) / 10 });
  return out;
}
const humanTaps = (points, seed = 3) => {
  const rnd = seeded(seed);
  let t = 600;
  return points.map((p) => {
    t += 700 + Math.round(rnd() * 700);
    return { t, x: p.x, y: p.y };
  });
};
const linearScript = (fromX, toX, steps = 20, stepMs = 25) =>
  Array.from({ length: steps + 1 }, (_, i) => ({ t: i * stepMs, x: fromX + ((toX - fromX) * i) / steps, y: 80 }));

const knownPuzzle = async (type) => {
  const image = Buffer.from('png-bytes');
  switch (type) {
    case 'slider':
      return { type, image, piece: Buffer.from('piece'), width: 320, height: 160, pieceWidth: 70, pieceHeight: 70,
        answer: { kind: 'slider', x: 180, y: 60, size: 70, start: { x: 6, y: 166 }, tolerance: 6 } };
    case 'rotate':
      return { type, image, width: 192, height: 192, answer: { kind: 'rotate', shownAngle: 100, tolerance: 10 } };
    case 'icons':
      return { type, image, width: 340, height: 210, count: 3,
        answer: { kind: 'icons', targets: [{ x: 60, y: 90 }, { x: 200, y: 120 }, { x: 130, y: 170 }], tolerance: 17 } };
    case 'swap':
      return { type, image, width: 360, height: 216, count: 2, columns: 5, rows: 3,
        answer: { kind: 'swap', columns: 5, rows: 3, tileWidth: 72, tileHeight: 72, a: { col: 1, row: 0 }, b: { col: 3, row: 2 } } };
    case 'pair':
      return { type, image, width: 360, height: 240, count: 2,
        answer: { kind: 'pair', targets: [{ x: 60, y: 70 }, { x: 280, y: 180 }], tolerance: 18 } };
    case 'shadow':
      return { type, image, width: 360, height: 250, count: 2,
        answer: { kind: 'shadow', from: { x: 130, y: 190 }, to: { x: 220, y: 60 }, fromTolerance: 19, toTolerance: 26 } };
    case 'ring':
      return { type, image, piece: Buffer.from('piece'), width: 216, height: 216, pieceWidth: 124, pieceHeight: 124,
        answer: { kind: 'ring', shownAngle: 120, tolerance: 14 } };
    case 'gobang':
      return { type, image, width: 240, height: 240, count: 2, columns: 4, rows: 4,
        answer: { kind: 'gobang', columns: 4, rows: 4, tileWidth: 60, tileHeight: 60, from: { col: 0, row: 3 }, to: { col: 2, row: 0 } } };
    case 'odd':
      return { type, image, width: 360, height: 220, count: 1, answer: { kind: 'odd', target: { x: 210, y: 110 }, tolerance: 26 } };
    case 'scale':
      return { type, image, piece: Buffer.from('piece'), width: 360, height: 220, pieceWidth: 128, pieceHeight: 128,
        answer: { kind: 'scale', targetScale: 1.3, tolerance: 0.11 } };
    case 'keypath':
      return { type, image, width: 360, height: 220, count: 2,
        answer: { kind: 'keypath', from: { x: 44, y: 110 }, to: { x: 316, y: 176 }, fromTolerance: 30, toTolerance: 30 } };
    default:
      throw new Error(`unknown type ${type}`);
  }
};

function linkDrag(from, to, seed) {
  const trace = humanDrag(from.x, to.x, { seed, fromY: from.y, toY: to.y, durationMs: 1000 });
  const first = trace[0];
  const last = trace[trace.length - 1];
  return { taps: [{ x: first.x, y: first.y }, { x: last.x, y: last.y }], input: 'pointer', trace };
}
function humanAnswer(type) {
  switch (type) {
    case 'slider':
      return { type, x: 182, y: 62, trace: humanDrag(20, 205, { seed: 11, fromY: 190, toY: 90 }) };
    case 'rotate':
      return { type, angle: 262, trace: humanDrag(0, 100, { seed: 5, durationMs: 1200 }).map((s) => ({ ...s, x: 96 + 60 * Math.cos(s.x / 50), y: 96 + 60 * Math.sin(s.x / 50) })) };
    case 'icons': {
      const taps = [{ x: 62, y: 91 }, { x: 198, y: 121 }, { x: 131, y: 168 }];
      return { type, taps, trace: humanTaps(taps) };
    }
    case 'swap': return { type, ...linkDrag({ x: 100, y: 30 }, { x: 250, y: 170 }, 21) };
    case 'pair': return { type, ...linkDrag({ x: 62, y: 72 }, { x: 278, y: 178 }, 22) };
    case 'shadow': return { type, ...linkDrag({ x: 128, y: 188 }, { x: 222, y: 62 }, 23) };
    case 'ring':
      return { type, angle: 240, trace: humanDrag(0, 100, { seed: 6, durationMs: 1100 }).map((s) => ({ ...s, x: 108 + 50 * Math.cos(s.x / 50), y: 108 + 50 * Math.sin(s.x / 50) })) };
    case 'gobang': return { type, ...linkDrag({ x: 30, y: 210 }, { x: 150, y: 30 }, 24) };
    case 'odd': return { type, taps: [{ x: 212, y: 109 }], input: 'pointer', trace: [{ t: 0, x: 212, y: 109 }] };
    case 'scale':
      return { type, scale: 1.3, input: 'keyboard', trace: [{ t: 0, x: 105, y: 0 }, { t: 180, x: 115, y: 0 }, { t: 360, x: 125, y: 0 }, { t: 540, x: 130, y: 0 }] };
    case 'keypath': return { type, ...linkDrag({ x: 44, y: 110 }, { x: 316, y: 176 }, 25) };
    default: throw new Error(`unknown type ${type}`);
  }
}

// ---- a world: gate + store that logs every call ----
function makeWorld(cfg) {
  rngState = cfg.seed >>> 0;
  let now = T0;
  const clock = () => now;
  const inner = memoryStore({ clock });
  const w = { calls: [], down: false, errors: 0, clock, inner, cfg };
  const store = {};
  for (const name of ['set', 'get', 'getDel', 'del', 'incr', 'windowHit', 'windowAdd', 'windowCount', 'distinctAdd', 'distinctCount', 'distinctHas']) {
    store[name] = (...args) => {
      if (w.down) return Promise.reject(new Error('store down'));
      // The PHP recording store logs `set` without its options object.
      w.calls.push(name === 'set' ? ['set', args[0], args[1], args[2]] : [name, ...args]);
      return inner[name](...args);
    };
  }
  w.store = store;
  w.advance = (ms) => { now += ms; };
  w.reseed = (n) => { rngState = n >>> 0; };
  w.take = () => {
    const out = { calls: w.calls, errors: w.errors };
    w.calls = [];
    w.errors = 0;
    return out;
  };
  const onError = () => { w.errors += 1; };
  w.kelid = createKelid({
    secret: SECRET, store, clock, puzzleSource: knownPuzzle,
    pow: cfg.pow === false ? false : { difficulty: cfg.pow ?? 300 },
    ...(cfg.checkbox ? { checkbox: true } : {}),
    ...(cfg.accessible ? { accessible: true } : {}),
    ...(cfg.ttlSeconds !== undefined ? { ttlSeconds: cfg.ttlSeconds } : {}),
  });
  w.risk = createRisk({ store, clock, onError, ...(cfg.risk !== undefined ? { config: cfg.risk } : {}) });
  w.clearance = cfg.clearance === false ? undefined : createClearance({ store, risk: w.risk, clock, costlyBudget: cfg.budget ?? 3 });
  w.gate = createGate({
    kelid: w.kelid, risk: w.risk, store, clearance: w.clearance, clock, onError,
    ...(cfg.challengeLimits !== undefined ? { challengeLimits: cfg.challengeLimits } : {}),
  });
  return w;
}

const errorWire = (error) => {
  if (error instanceof KelidGateError) {
    return { ok: false, gate: { code: error.code, status: error.status, body: wire(error.body), headers: error.headers } };
  }
  if (error instanceof KelidError) return { ok: false, kelid: { code: error.code, message: error.message } };
  return { ok: false, other: String(error?.message ?? error) };
};
const requestWire = (r) => ({
  action: r.action, keys: wire(r.keys), signals: wire(r.signals) ?? null, userAgent: r.userAgent ?? null,
  hasSolution: r.solution !== undefined, solution: wire(r.solution) ?? null, cost: wire(r.cost) ?? null, minLevel: r.minLevel ?? null,
});
const assessmentWire = (a) => ({ score: a.score, level: a.level, reasons: a.reasons, underAttack: a.underAttack, degraded: a.degraded });

/** A scenario: a world, its recorded steps, and helpers that run an operation and record it. */
function scenario(name, cfg) {
  let w;
  const out = { name, cfg: wire(cfg), steps: [], constructError: null };
  try {
    w = makeWorld(cfg);
  } catch (error) {
    out.constructError = { code: error.code, message: error.message };
    return { out, w: undefined };
  }
  const record = async (op, input, fn, shape) => {
    let expect;
    try {
      expect = { ok: true, ...shape(await fn()) };
    } catch (error) {
      expect = errorWire(error);
    }
    const log = w.take();
    const step = { op, ...input, expect, ...log };
    // Node draws the challenge id before it validates the level, PHP validates first: both sides
    // restart the random stream after a configuration error so that the streams stay aligned.
    if (expect.kelid !== undefined) {
      step.reseed = (cfg.seed * 31 + out.steps.length) >>> 0;
      w.reseed(step.reseed);
    }
    out.steps.push(step);
    return expect;
  };
  const s = {
    out, w,
    adv(ms) { w.advance(ms); out.steps.push({ op: 'advance', ms }); },
    setDown(down) { w.down = down; out.steps.push({ op: 'storeDown', down }); },
    enforce: (request) => record('enforce', { request: requestWire(request) }, () => w.gate.enforce(request),
      (r) => ({ level: r.level, cleared: r.cleared, assessment: assessmentWire(r.assessment) })),
    outcome: (request, outcome) => record('recordOutcome', { request: requestWire(request), outcome }, () => w.gate.recordOutcome(request, outcome), () => ({})),
    challenge: async (request) => {
      let challenge;
      const expect = await record('challenge', { request: wire(request) }, async () => { challenge = await w.gate.challenge(request); return challenge; },
        (c) => ({ challenge: JSON.parse(JSON.stringify(c)) }));
      return expect.ok ? challenge : undefined;
    },
    oob: (request) => record('passOutOfBand', { request: wire(request) }, () => w.gate.passOutOfBand(request),
      (p) => ({ proof: { action: p.action, level: p.level, type: p.type ?? null, bindTo: p.bindTo ?? null, verifiedAt: p.verifiedAt, accessible: p.accessible, input: p.input ?? null } })),
    failures: (keys, signals) => record('failuresSince', { keys: wire(keys), signals: wire(signals) ?? null }, () => w.risk.failuresSince(keys, { signals }, 0), (n) => ({ count: n })),
    /** What a person who solved the known puzzle of `challenge` sends (the trace gets its own timing, like a real attempt). */
    solve(challenge, overrides = {}) {
      const powNumber = challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0);
      if (challenge.type === undefined) return { id: challenge.id, powNumber, ...overrides };
      const answer = humanAnswer(challenge.type);
      let drift = 0;
      const trace = answer.trace?.map((sample, index) => {
        if (index > 0) drift += sint(0, 3);
        return { ...sample, t: sample.t + drift };
      });
      return { id: challenge.id, powNumber, ...answer, ...(trace !== undefined ? { trace } : {}), ...overrides };
    },
  };
  return { out, w, s };
}

const request = (over = {}) => ({
  action: 'login',
  keys: { ip: '203.0.113.7', account: 'alice', subject: 'alice' },
  signals: { deviceId: 'dev-alice', jsOk: true, fillTimeMs: 4000 },
  userAgent: BROWSER,
  ...over,
});
const scenarios = [];
let seedCounter = 1000;
const world = (name, cfg = {}) => {
  const made = scenario(name, { seed: (seedCounter += 17), ...cfg });
  scenarios.push(made.out);
  return made.s;
};
const challengeOf = (req, level = 'captcha', extra = {}) => ({
  action: req.action, ip: req.keys.ip, deviceId: req.signals?.deviceId, level, ...extra,
});
/** A challenge requested like the browser does and solved like a person. */
const solved = async (s, req, level = 'captcha', extra = {}) => {
  const challenge = await s.challenge(challengeOf(req, level, extra));
  s.adv(5000);
  return s.solve(challenge);
};
const attempt = async (s, req, passwordOk) => {
  const result = await s.enforce(req);
  await s.outcome(req, passwordOk ? 'success' : 'failure');
  return result;
};
const WRONG = { x: 1, y: 1, angle: 1, scale: 0.01, taps: [] };

// ======== scenarios from test/gate.test.ts ========
{
  const s = world('normal user');
  const req = request();
  await attempt(s, req, true); s.adv(60_000); await attempt(s, req, false); s.adv(60_000); await attempt(s, req, true);
}
{
  const s = world('escalation allow-pow-captcha');
  const req = request();
  for (let i = 0; i < 2; i += 1) { await attempt(s, req, false); s.adv(20_000); }
  await s.enforce(req);
  const solution = await solved(s, req, 'pow');
  await attempt(s, { ...req, solution }, false);
  s.adv(20_000);
  await s.enforce(req);
  const puzzle = await solved(s, req);
  await attempt(s, { ...req, solution: puzzle }, false);
}
{
  const s = world('wrong and expired');
  const req = request({ minLevel: 'captcha' });
  const wrong = await solved(s, req);
  await s.enforce({ ...req, solution: { ...wrong, ...WRONG } });
  const stale = await solved(s, req);
  s.adv(200_000);
  await s.enforce({ ...req, solution: stale });
}
{
  const s = world('expired never counts, wrong ones block the guesser');
  const req = request({ minLevel: 'captcha' });
  for (let i = 0; i < 6; i += 1) {
    const stale = await solved(s, req);
    s.adv(200_000);
    await s.enforce({ ...req, solution: stale });
  }
  await s.failures(req.keys, req.signals);
  for (let i = 0; i < 6; i += 1) {
    const wrong = await solved(s, req);
    const r = await s.enforce({ ...req, solution: { ...wrong, ...WRONG } });
    if (!r.ok && r.gate?.code === 'blocked') break;
  }
  await s.failures(req.keys, req.signals);
}
{
  const s = world('parallel submissions of one solution', { clearance: false });
  const req = request({ minLevel: 'captcha' });
  const solution = await solved(s, req);
  for (let i = 0; i < 20; i += 1) await s.enforce({ ...req, solution });
}
{
  const s = world('credential stuffing');
  for (let i = 0; i < 40; i += 1) {
    const req = request({ keys: { ip: '198.51.100.9', account: `user${i}`, subject: `user${i}` }, signals: { deviceId: 'stuffer', jsOk: true, fillTimeMs: 3000 } });
    const r = await s.enforce(req);
    if (!r.ok && r.gate?.code === 'blocked') break;
    await s.outcome(req, 'failure');
    s.adv(2_000);
  }
}
{
  const s = world('spreading over a /24');
  for (let i = 0; i < 14; i += 1) {
    await s.outcome(request({ keys: { ip: `192.0.2.${i + 10}`, account: `v${i}`, subject: `v${i}` }, signals: { jsOk: true } }), 'failure');
  }
  await s.enforce(request({ keys: { ip: '192.0.2.200', account: 'someone-new' } }));
}
{
  const s = world('block lasts and relaxes');
  const req = request();
  for (let i = 0; i < 6; i += 1) await s.outcome(req, 'failure');
  await s.enforce(req);
  s.adv(16 * 60_000);
  await s.enforce(req);
}
{
  const s = world('plain http bot');
  const bot = { action: 'login', keys: { ip: '203.0.113.50', account: 'a', subject: 'a' }, userAgent: 'curl/8.4.0' };
  await s.enforce(bot);
  for (let i = 0; i < 3; i += 1) await s.outcome(bot, 'failure');
  await s.enforce(bot);
}
{
  const s = world('webdriver bot gets no clearance');
  const req = request({ signals: { deviceId: 'bot', jsOk: true, webdriver: true, fillTimeMs: 50 } });
  await s.enforce(req);
  const solution = await solved(s, req);
  await s.enforce({ ...req, solution });
  await s.enforce(req);
}
{
  const s = world('recovery after success');
  const req = request();
  for (let i = 0; i < 3; i += 1) await s.outcome(req, 'failure');
  await s.enforce(req);
  await s.outcome(req, 'success');
  await s.enforce(req);
  await s.enforce({ ...req, signals: { ...req.signals, deviceId: 'new-phone' } });
}
{
  const s = world('clearance cheap actions');
  const req = request();
  for (let i = 0; i < 4; i += 1) await s.outcome(req, 'failure');
  const solution = await solved(s, req);
  await s.enforce({ ...req, solution });
  await s.enforce(req);
}
{
  const s = world('clearance ends with failures');
  const req = request({ minLevel: 'captcha' });
  await s.enforce({ ...req, solution: await solved(s, req) });
  await s.enforce(req);
  for (let i = 0; i < 3; i += 1) await s.outcome(req, 'failure');
  await s.enforce(req);
}
{
  const s = world('costly budget sms', { budget: 3 });
  const sms = request({ action: 'send-sms', minLevel: 'captcha', cost: 1 });
  await s.enforce(sms);
  await s.enforce({ ...sms, solution: await solved(s, sms) });
  await s.enforce(sms); await s.enforce(sms); await s.enforce(sms);
  await s.enforce({ ...sms, solution: await solved(s, sms) });
  await s.enforce(sms);
}
{
  const s = world('costly budget concurrency', { budget: 3 });
  const sms = request({ action: 'send-sms', minLevel: 'captcha', cost: 1 });
  await s.enforce({ ...sms, solution: await solved(s, sms) });
  for (let i = 0; i < 10; i += 1) await s.enforce(sms);
}
{
  const s = world('cheap actions do not spend the budget', { budget: 1 });
  const req = request({ minLevel: 'captcha' });
  await s.enforce({ ...req, solution: await solved(s, req) });
  for (let i = 0; i < 5; i += 1) await s.enforce(req);
}
{
  const s = world('hostile costs');
  for (const cost of [Number.NaN, Number.POSITIVE_INFINITY, 1e12, -1, 0.5, 2.5]) {
    const sms = request({ action: 'sms', minLevel: 'captcha', cost: 1, keys: { ip: '203.0.113.9' }, signals: { deviceId: 'dev-1', jsOk: true, fillTimeMs: 4000 } });
    await s.enforce({ ...sms, solution: await solved(s, sms) });
    await s.enforce({ ...sms, cost });
  }
}
{
  const s = world('block revokes the clearance');
  const req = request({ minLevel: 'captcha' });
  await s.enforce({ ...req, solution: await solved(s, req) });
  for (let i = 0; i < 7; i += 1) await s.outcome(req, 'failure');
  await s.enforce(req);
  s.adv(20 * 60_000);
  await s.enforce(req);
}
{
  const s = world('challenge issuance limits');
  const ask = (ip, deviceId) => s.challenge({ action: 'login', ip, deviceId });
  for (let i = 0; i < 21; i += 1) await ask('203.0.113.1');
  await ask('203.0.113.2');
  for (let i = 0; i < 21; i += 1) await ask(`198.51.${i}.1`, 'harvester');
  s.adv(61_000);
  await ask('203.0.113.1');
  for (let i = 0; i < 6; i += 1) await ask(`2001:db8:abcd:${i}::1`);
  for (let i = 0; i < 4; i += 1) await ask('::ffff:203.0.113.9');
}
{
  const s = world('challenge limits per prefix', { challengeLimits: { perIpPrefix: { limit: 4, windowSeconds: 30 } } });
  for (let i = 0; i < 7; i += 1) await s.challenge({ action: 'login', ip: `203.0.113.${i}` });
  s.adv(31_000);
  await s.challenge({ action: 'login', ip: '203.0.113.9' });
}
{
  const s = world('challenge limits off', { challengeLimits: false });
  for (let i = 0; i < 30; i += 1) await s.challenge({ action: 'login', ip: '203.0.113.1', deviceId: 'd' });
}
{
  const s = world('fail safe when the store is down');
  const req = request();
  await s.enforce(req);
  s.setDown(true);
  await s.enforce(req);
  await s.enforce({ ...req, solution: { id: 'a'.repeat(32), powNumber: 1 } });
  await s.outcome(req, 'failure');
  await s.challenge({ action: 'login', ip: '1.2.3.4' });
  await s.oob({ action: 'login', keys: { ip: '1.2.3.4', account: 'a' } });
  await s.enforce({ ...req, minLevel: 'captcha' });
  s.setDown(false);
  await s.enforce(req);
}
{
  const s = world('counters under concurrency');
  const req = request();
  for (let i = 0; i < 60; i += 1) await s.outcome(req, 'failure');
  await s.failures(req.keys, req.signals);
}
{
  const s = world('adaptive pow', { pow: 100, challengeLimits: false });
  await s.challenge({ action: 'login', ip: '203.0.113.30' });
  for (let i = 0; i < 4; i += 1) await s.outcome({ action: 'login', keys: { ip: '203.0.113.30' }, signals: { deviceId: `d${i}` } }, 'failure');
  await s.challenge({ action: 'login', ip: '203.0.113.30' });
  await s.challenge({ action: 'login', ip: '192.0.2.77' });
  for (let i = 0; i < 30; i += 1) await s.outcome({ action: 'login', keys: { ip: '203.0.113.31' } }, 'failure');
  await s.challenge({ action: 'login', ip: '203.0.113.31' });
  await s.challenge({ action: 'login', ip: '203.0.113.31', deviceId: 'dd' });
}
{
  const s = world('adaptive pow capped', { pow: 2_000_000, challengeLimits: false });
  for (let i = 0; i < 30; i += 1) await s.outcome({ action: 'login', keys: { ip: '203.0.113.32' } }, 'failure');
  await s.challenge({ action: 'login', ip: '203.0.113.32' });
}
{
  const s = world('attack mode triples the work', { risk: { attackMode: { failuresThreshold: 3, windowMinutes: 5, scoreBoost: 30 } } });
  await s.challenge({ action: 'login', ip: '198.51.100.77' });
  for (let i = 0; i < 3; i += 1) await s.outcome({ action: 'login', keys: { ip: `198.51.100.${80 + i}` } }, 'failure');
  await s.challenge({ action: 'login', ip: '198.51.100.77' });
  await s.enforce(request({ keys: { ip: '198.51.100.77', account: 'x' }, signals: { deviceId: 'bot-1', jsOk: true, untrusted: true } }));
}
{
  const s = world('no proof of work', { pow: false });
  const req = request({ signals: { deviceId: 'dev-alice', fillTimeMs: 4000 } });
  await s.enforce(req);
  await s.challenge({ action: 'login', ip: '203.0.113.7', level: 'pow' });
  await s.challenge({ action: 'login', ip: '203.0.113.7' });
}
{
  const s = world('accessible challenge', { pow: 100, accessible: true, challengeLimits: false });
  const ask = () => s.challenge({ action: 'login', ip: '203.0.113.70', accessible: true });
  await ask();
  for (let i = 1; i < 5; i += 1) await ask();
  await ask();
  await s.challenge({ action: 'login', ip: '203.0.113.70' });
  await s.challenge({ action: 'login', ip: '203.0.113.71', deviceId: 'acc', accessible: true });
  await s.challenge({ action: 'login', ip: '203.0.113.72', deviceId: 'acc', accessible: true });
  s.adv(15 * 60_000 + 1000);
  await ask();
}
{
  const s = world('accessible solution grants no clearance', { pow: 300, accessible: true });
  const req = { action: 'send-sms', keys: { ip: '198.51.100.50' }, signals: { deviceId: 'acc-dev', jsOk: true, fillTimeMs: 3000 }, userAgent: BROWSER, minLevel: 'captcha', cost: 1 };
  const challenge = await s.challenge({ action: 'send-sms', ip: '198.51.100.50', deviceId: 'acc-dev', accessible: true });
  const stored = JSON.parse(await s.w.inner.get(`challenge:${challenge.id}`));
  const powNumber = challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0);
  s.adv(2000);
  await s.enforce({ ...req, solution: { id: challenge.id, powNumber, text: stored.puzzle.expected, input: 'keyboard' } });
  await s.enforce(req);
  const wrong = await s.challenge({ action: 'send-sms', ip: '198.51.100.50', deviceId: 'acc-dev', accessible: true });
  s.adv(2000);
  await s.enforce({ ...req, solution: { id: wrong.id, powNumber: 0, text: 'nope', input: 'keyboard' } });
}
{
  const s = world('accessible disabled');
  await s.challenge({ action: 'login', ip: '203.0.113.7', accessible: true });
}
{
  const s = world('checkbox disabled falls back to the puzzle');
  const ELEVATED = { deviceId: 'dev-alice', fillTimeMs: 100 };
  await s.enforce(request({ signals: ELEVATED }));
  await s.enforce(request({ minLevel: 'checkbox' }));
  await s.challenge({ action: 'login', ip: '203.0.113.7', deviceId: 'dev-alice', level: 'checkbox' });
}
{
  const s = world('pow level needs proof of work', { pow: false });
  await s.challenge({ action: 'login', ip: '203.0.113.7', level: 'pow' });
}

// ======== scenarios from test/checkbox.test.ts ========
let answerSeed = 100;
const pointerAnswer = (overrides = {}) => {
  answerSeed += 1;
  const trace = humanDrag(8, 140, { seed: answerSeed, y: 28, durationMs: 700 });
  const last = trace[trace.length - 1];
  return { type: 'checkbox', input: 'pointer', click: { x: last.x, y: last.y }, box: { width: 300, height: 56 }, elapsedMs: 2500, trace, ...overrides };
};
const keyboardAnswer = () => ({ type: 'checkbox', input: 'keyboard', click: { x: 150, y: 28 }, box: { width: 300, height: 56 }, elapsedMs: 2500 });
const solveCheckbox = (challenge, answer = pointerAnswer(), overrides = {}) => ({
  id: challenge.id, powNumber: challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0), ...answer, ...overrides,
});
const cbWorld = (name, cfg = {}) => world(name, { checkbox: true, pow: 300, ...cfg });
const cbChallenge = (s, req, level = 'checkbox') => s.challenge(challengeOf(req, level, { userAgent: req.userAgent }));
const ELEVATED = { deviceId: 'dev-alice', fillTimeMs: 100 };

{
  const s = cbWorld('checkbox passes, earns no clearance');
  const req = request({ minLevel: 'checkbox' });
  await s.enforce(req);
  const challenge = await cbChallenge(s, req);
  s.adv(3000);
  await s.enforce({ ...req, solution: solveCheckbox(challenge) });
  const strict = request({ minLevel: 'captcha' });
  await s.enforce(strict);
  const again = await cbChallenge(s, req);
  s.adv(3000);
  await s.enforce({ ...strict, solution: solveCheckbox(again) });
}
{
  const s = cbWorld('checkbox keyboard pass');
  const req = request({ minLevel: 'checkbox' });
  const challenge = await cbChallenge(s, req);
  s.adv(3000);
  await s.enforce({ ...req, solution: solveCheckbox(challenge, keyboardAnswer()) });
  const touch = await cbChallenge(s, req);
  s.adv(3000);
  await s.enforce({ ...req, solution: solveCheckbox(touch, { ...keyboardAnswer(), input: 'touch' }) });
}
{
  const s = cbWorld('checkbox score bands');
  const at = (signals) => s.enforce(request({ signals }));
  await at(ELEVATED);
  await at({ deviceId: 'dev-x', jsOk: true, fillTimeMs: 100 });
  await at({ deviceId: 'dev-y', fillTimeMs: 4000 });
  await at({ deviceId: 'dev-z', jsOk: true, fillTimeMs: 4000, untrusted: true });
}
{
  const s = world('checkbox threshold out of band', { checkbox: true, risk: { checkbox: { threshold: 70 } } });
  void s;
}
{
  const s = world('checkbox threshold too low', { checkbox: true, risk: { checkbox: { threshold: 20 } } });
  void s;
}
{
  const s = world('checkbox threshold fine without checkbox', { checkbox: false, risk: { checkbox: { threshold: 70 } } });
  await s.enforce(request());
}
const escalationOf = async (s, req, answer) => {
  const challenge = await cbChallenge(s, req);
  s.adv(3000);
  return s.enforce({ ...req, solution: solveCheckbox(challenge, answer) });
};
{
  const s = cbWorld('too fast click escalates without a failure');
  const req = request({ minLevel: 'checkbox' });
  const challenge = await cbChallenge(s, req);
  s.adv(200);
  await s.enforce({ ...req, solution: solveCheckbox(challenge, pointerAnswer({ elapsedMs: 150 })) });
  await s.failures(req.keys, req.signals);
}
{
  const s = cbWorld('synthetic approach escalates, puzzle then passes');
  const req = request({ minLevel: 'checkbox' });
  const trace = linearScript(8, 140, 20, 25).map((sample) => ({ ...sample, y: 28 }));
  const last = trace[trace.length - 1];
  await escalationOf(s, req, pointerAnswer({ trace, click: { x: last.x, y: last.y } }));
  const puzzle = await s.challenge(challengeOf(req, 'captcha'));
  s.adv(5000);
  await s.enforce({ ...req, solution: s.solve(puzzle) });
}
{
  const s = cbWorld('unobserved pass at a high score');
  const req = request({ signals: ELEVATED });
  await escalationOf(s, req, keyboardAnswer());
  const challenge = await cbChallenge(s, req);
  s.adv(3000);
  await s.enforce({ ...req, solution: solveCheckbox(challenge) });
}
{
  const s = cbWorld('untrusted signal escalates', { risk: { signals: { untrusted: 5 } } });
  await escalationOf(s, request({ minLevel: 'checkbox', signals: { deviceId: 'dev-alice', jsOk: true, fillTimeMs: 4000, untrusted: true } }), pointerAnswer());
}
{
  const s = cbWorld('webdriver escalates');
  await escalationOf(s, request({ minLevel: 'checkbox', signals: { deviceId: 'dev-alice', jsOk: true, fillTimeMs: 4000, webdriver: true } }), pointerAnswer());
}
{
  const s = cbWorld('tampered and hidden escalate', { risk: { signals: { tampered: 5 } } });
  await escalationOf(s, request({ minLevel: 'checkbox', signals: { deviceId: 'dev-alice', jsOk: true, fillTimeMs: 4000, tampered: true } }), pointerAnswer());
  await escalationOf(s, request({ minLevel: 'checkbox', signals: { deviceId: 'dev-bob', jsOk: true, fillTimeMs: 4000, hidden: true } }), pointerAnswer());
}
{
  const s = cbWorld('escalates under attack', { risk: { attackMode: { failuresThreshold: 2, scoreBoost: 1 } } });
  const req = request({ minLevel: 'checkbox' });
  const challenge = await cbChallenge(s, req);
  s.adv(3000);
  const solution = solveCheckbox(challenge);
  for (const ip of ['198.51.100.1', '198.51.100.2']) await s.outcome({ action: 'login', keys: { ip, account: ip } }, 'failure');
  await s.enforce({ ...req, solution });
}
{
  const s = cbWorld('context change escalates (prefix, user agent)');
  const req = request({ minLevel: 'checkbox' });
  const run = async (over) => {
    const challenge = await cbChallenge(s, req);
    s.adv(3000);
    return s.enforce({ ...req, ...over, solution: solveCheckbox(challenge) });
  };
  await run({ keys: { ...req.keys, ip: '203.0.113.200' } });
  await run({ userAgent: OTHER_BROWSER });
  await run({ keys: { ...req.keys, ip: '198.51.100.5' } });
  await run({ userAgent: `${BROWSER} ${'x'.repeat(600)}` });
}
{
  const s = cbWorld('three escalations then puzzle straight away');
  const req = request({ minLevel: 'checkbox' });
  for (let i = 0; i < 3; i += 1) {
    const challenge = await cbChallenge(s, req);
    s.adv(300);
    await s.enforce({ ...req, solution: solveCheckbox(challenge, pointerAnswer({ elapsedMs: 100 })) });
  }
  const direct = await cbChallenge(s, req);
  await s.enforce(req);
  s.adv(5000);
  await s.enforce({ ...req, solution: s.solve(direct) });
  await cbChallenge(s, request({ signals: { deviceId: 'dev-bob', jsOk: true } }));
  s.adv(16 * 60_000);
  await cbChallenge(s, req);
}
{
  const s = cbWorld('checkbox failures: bad pow, expired, replay');
  const req = request({ minLevel: 'checkbox' });
  const bad = await cbChallenge(s, req);
  s.adv(3000);
  const good = solveCheckbox(bad);
  await s.enforce({ ...req, solution: { ...good, powNumber: good.powNumber === 0 ? 1 : 0 } });
  await s.failures(req.keys, req.signals);
  const stale = await cbChallenge(s, req);
  s.adv(200_000);
  await s.enforce({ ...req, solution: solveCheckbox(stale) });
  const answer = pointerAnswer();
  const first = await cbChallenge(s, req);
  s.adv(3000);
  await s.enforce({ ...req, solution: solveCheckbox(first, answer) });
  const replayed = await cbChallenge(s, req);
  s.adv(3000);
  await s.enforce({ ...req, solution: solveCheckbox(replayed, answer) });
  await s.failures(req.keys, req.signals);
}
{
  const s = cbWorld('checkbox parallel submissions');
  const req = request({ minLevel: 'checkbox' });
  const challenge = await cbChallenge(s, req);
  s.adv(3000);
  const solution = solveCheckbox(challenge);
  for (let i = 0; i < 15; i += 1) await s.enforce({ ...req, solution });
}
{
  const malformed = [
    {}, null, 'x', { id: 'a'.repeat(32), powNumber: Number.NaN },
    { id: 'a'.repeat(32), powNumber: 0, click: { x: Number.NaN, y: 1 } },
    { id: 'a'.repeat(32), powNumber: 0, trace: Array.from({ length: 5000 }, () => ({ t: 1, x: 1, y: 1 })) },
    [], 5, true, { id: 'A'.repeat(32) }, { id: 'a'.repeat(32), powNumber: -1 }, { id: 'a'.repeat(32), powNumber: 1.5 },
    { id: 'a'.repeat(32), powNumber: 0, type: 'nope' }, { id: 'a'.repeat(32), powNumber: 0, taps: Array.from({ length: 7 }, () => ({ x: 1, y: 1 })) },
  ];
  for (const [i, solution] of malformed.entries()) {
    const s = cbWorld(`malformed payload ${i}`);
    await s.enforce({ ...request({ minLevel: 'checkbox' }), solution });
  }
}
{
  const s = cbWorld('checkbox pow scales with failures');
  const req = request({ minLevel: 'checkbox' });
  await cbChallenge(s, req);
  for (let i = 0; i < 4; i += 1) await s.outcome(req, 'failure');
  await cbChallenge(s, req);
}
{
  const s = cbWorld('clearance waives the checkbox');
  const puzzleReq = request({ minLevel: 'captcha' });
  const puzzle = await s.challenge(challengeOf(puzzleReq, 'captcha'));
  s.adv(5000);
  await s.enforce({ ...puzzleReq, solution: s.solve(puzzle) });
  await s.enforce(request({ minLevel: 'checkbox' }));
}
{
  const s = cbWorld('solution of another action or device is expired');
  const req = request({ minLevel: 'checkbox' });
  const challenge = await cbChallenge(s, req);
  s.adv(3000);
  await s.enforce({ ...req, action: 'signup', solution: solveCheckbox(challenge) });
  const second = await cbChallenge(s, req);
  s.adv(3000);
  await s.enforce({ ...req, signals: { ...req.signals, deviceId: 'dev-other' }, solution: solveCheckbox(second) });
}

// ======== out-of-band passes ========
const oobWorld = (name, cfg = {}) => cbWorld(name, cfg);
const oobReq = (over = {}) => ({ action: 'login', keys: { ip: '203.0.113.7', account: 'alice' }, signals: { deviceId: 'dev-alice' }, ...over });
{
  const s = oobWorld('oob single use');
  await s.oob(oobReq());
  const req = request({ minLevel: 'checkbox' });
  await s.enforce(req);
  await s.enforce(req);
}
{
  const s = oobWorld('oob covers pow, not captcha');
  await s.oob(oobReq());
  await s.enforce(request({ signals: { deviceId: 'dev-alice', fillTimeMs: 4000 } }));
  await s.oob(oobReq());
  await s.enforce(request({ minLevel: 'captcha' }));
  await s.oob(oobReq());
  await s.enforce(request({ signals: { deviceId: 'dev-alice', jsOk: true, untrusted: true } }));
}
{
  const s = oobWorld('oob only for the same action, device and account');
  await s.oob(oobReq());
  const base = request({ minLevel: 'checkbox' });
  for (const over of [{ action: 'signup' }, { keys: { ...base.keys, account: 'bob' } }, { keys: { ip: base.keys.ip } }, { signals: { deviceId: 'dev-mallory', jsOk: true } }]) {
    await s.enforce({ ...base, ...over });
  }
  await s.enforce({ ...base, keys: { ...base.keys, account: ' ALICE ' } });
}
{
  const s = oobWorld('oob binds to the address without a device');
  await s.oob(oobReq({ signals: undefined }));
  const base = request({ minLevel: 'checkbox', signals: { jsOk: true, fillTimeMs: 4000 } });
  await s.enforce({ ...base, keys: { ...base.keys, ip: '198.51.100.9' } });
  await s.enforce(base);
}
{
  const s = oobWorld('oob expires');
  await s.oob(oobReq());
  s.adv(6 * 60_000);
  await s.enforce(request({ minLevel: 'checkbox' }));
}
{
  const s = oobWorld('oob limits');
  for (let i = 0; i < 3; i += 1) await s.oob(oobReq({ keys: { ip: `203.0.113.${i}`, account: 'alice' } }));
  await s.oob(oobReq({ keys: { ip: '203.0.113.50', account: 'Alice ' } }));
  for (let i = 0; i < 3; i += 1) await s.oob(oobReq({ keys: { ip: '198.51.100.1', account: `user${i}` } }));
  await s.oob(oobReq({ keys: { ip: '198.51.100.1', account: 'user9' } }));
  s.adv(3_601_000);
  await s.oob(oobReq());
  await s.oob(oobReq({ keys: { ip: '198.51.100.1', account: 'user9' } }));
}
{
  const s = oobWorld('oob invalid arguments');
  for (const r of [
    { action: '', keys: { ip: '1.1.1.1', account: 'a' } }, { action: 'login', keys: { ip: '', account: 'a' } },
    { action: 'login', keys: { ip: '1.1.1.1', account: '  ' } }, { action: 'x'.repeat(129), keys: { ip: '1.1.1.1', account: 'a' } },
    { action: 'login', keys: { ip: '1.1.1.1', account: 'a'.repeat(257) } }, { action: 'x'.repeat(128), keys: { ip: '1.1.1.1', account: 'a'.repeat(256) } },
    { action: '\u{1F600}'.repeat(65), keys: { ip: '1.1.1.1', account: 'a' } },
  ]) await s.oob(r);
}
{
  const s = oobWorld('oob without checkbox', { checkbox: false });
  await s.oob(oobReq());
  await s.enforce(request({ signals: { deviceId: 'dev-alice', fillTimeMs: 4000 } }));
}

// ======== seeded random worlds ========
const CONFIGS = [
  { checkbox: false, pow: 300 },
  { checkbox: true, pow: 300 },
  { checkbox: true, pow: 150, accessible: true, budget: 2 },
  { checkbox: false, pow: 300, clearance: false, challengeLimits: { perIp: { limit: 6, windowSeconds: 30 }, perDevice: { limit: 4, windowSeconds: 30 } } },
  { checkbox: true, pow: 300, risk: { attackMode: { failuresThreshold: 6, windowMinutes: 3, scoreBoost: 20 } } },
  { checkbox: false, pow: false },
];
const IPS = ['203.0.113.7', '203.0.113.8', '198.51.100.20', '2001:db8:1:2::5', '192.0.2.44'];
const ACCOUNTS = ['alice', 'bob', 'Carol', undefined];
const DEVICES = ['dev-a', 'dev-b', undefined];
const UAS = [BROWSER, OTHER_BROWSER, 'curl/8.4.0', undefined];
for (let n = 0; n < CONFIGS.length * 2; n += 1) {
  const s = world(`random world ${n}`, CONFIGS[n % CONFIGS.length]);
  const pending = [];
  const randomRequest = () => {
    const account = pick(ACCOUNTS);
    const signals = chance(0.15) ? undefined : {
      ...(chance(0.8) ? { deviceId: pick(DEVICES) } : {}), ...(chance(0.8) ? { jsOk: chance(0.9) } : {}),
      ...(chance(0.6) ? { fillTimeMs: pick([50, 700, 4000, 9000]) } : {}), ...(chance(0.1) ? { untrusted: true } : {}),
      ...(chance(0.05) ? { webdriver: true } : {}), ...(chance(0.05) ? { hidden: true } : {}),
    };
    if (signals?.deviceId === undefined && signals !== undefined) delete signals.deviceId;
    return {
      action: pick(['login', 'login', 'send-sms']),
      keys: { ip: pick(IPS), ...(account === undefined ? {} : { account, subject: account }) },
      signals, userAgent: pick(UAS),
      ...(chance(0.25) ? { minLevel: pick(['pow', 'checkbox', 'captcha']) } : {}),
      ...(chance(0.3) ? { cost: pick([0, 1, 1, 2, 0.5]) } : {}),
    };
  };
  const solutionFor = (challenge, req) => {
    if (challenge.level === 'checkbox') {
      const mode = pick(['pointer', 'pointer', 'keyboard', 'fast']);
      if (mode === 'keyboard') return solveCheckbox(challenge, keyboardAnswer());
      return solveCheckbox(challenge, pointerAnswer(mode === 'fast' ? { elapsedMs: 100 } : {}));
    }
    if (challenge.accessible) return { id: challenge.id, powNumber: challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0), text: 'wrong words', input: 'keyboard' };
    return s.solve(challenge, chance(0.2) ? WRONG : {});
  };
  for (let i = 0; i < 70; i += 1) {
    const r = srand();
    if (r < 0.14) s.adv(pick([200, 1000, 5000, 20_000, 61_000, 200_000, 16 * 60_000]));
    else if (r < 0.17) s.setDown(!s.w.down);
    else if (r < 0.37) {
      const req = randomRequest();
      const level = pick(['captcha', 'captcha', 'pow', 'checkbox']);
      const challenge = await s.challenge({
        action: req.action, ip: req.keys.ip, deviceId: req.signals?.deviceId, level, userAgent: req.userAgent,
        ...(chance(0.15) ? { accessible: true } : {}), ...(chance(0.1) ? { avoid: pick(['slider', 'rotate', 'icons']) } : {}),
      });
      if (challenge !== undefined) pending.push({ challenge, req });
    } else if (r < 0.62 && pending.length > 0) {
      const { challenge, req } = pending.splice(sint(0, pending.length - 1), 1)[0];
      s.adv(pick([100, 600, 1500, 3000]));
      const variant = chance(0.15) ? { ...req, action: 'other' } : req;
      await s.enforce({ ...variant, solution: solutionFor(challenge, req) });
      if (chance(0.15)) await s.enforce({ ...variant, solution: solutionFor(challenge, req) });
    } else if (r < 0.8) await s.enforce(randomRequest());
    else if (r < 0.93) await s.outcome(randomRequest(), pick(['failure', 'failure', 'success']));
    else {
      const req = randomRequest();
      if (req.keys.account !== undefined) await s.oob({ action: req.action, keys: { ip: req.keys.ip, account: req.keys.account }, signals: req.signals });
    }
  }
}

// ======== HTTP: handleChallengeRequest, parseSignals, clientIp ========
const httpCases = [];
{
  const bodies = [
    undefined, null, [], {}, 'x', 5, { action: '' }, { action: 5 }, { action: 'a'.repeat(129) }, { action: 'a'.repeat(128) },
    { action: '\u{1F600}'.repeat(65) }, { action: 'a', avoid: 'nope' }, { action: 'a', avoid: null }, { action: 'a', avoid: 5 },
    { action: 'a', avoid: 'rotate' }, { action: 'a', avoid: 'scale' }, { action: 'a', level: 'nope' }, { action: 'a', level: null },
    { action: 'a', level: 'pow' }, { action: 'a', level: 'checkbox' }, { action: 'a', level: 'captcha' },
    { action: 'a', deviceId: 5 }, { action: 'a', deviceId: '' }, { action: 'a', deviceId: null }, { action: 'a', deviceId: 'd'.repeat(129) },
    { action: 'a', deviceId: 'd'.repeat(128) }, { action: 'a', deviceId: 'dev-1' }, { action: 'a', accessible: 'yes' }, { action: 'a', accessible: true },
    { action: 'a', accessible: false }, { action: 'a', extra: { nested: true } }, { action: 'login' }, { action: 'other' },
  ];
  for (const [i, kind] of ['gate', 'gate-checkbox', 'kelid', 'gate-allowlist', 'kelid-accessible'].entries()) {
    const cfg = { seed: 5000 + i, pow: 200, ...(kind === 'gate-checkbox' ? { checkbox: true } : {}), ...(kind === 'kelid-accessible' ? { accessible: true } : {}) };
    const w = makeWorld(cfg);
    const source = kind.startsWith('kelid') ? w.kelid : w.gate;
    const options = kind === 'gate-allowlist' ? { actions: ['login'] } : {};
    const steps = [];
    for (const body of bodies) {
      const info = { ip: '1.2.3.4', ...(chance(0.5) ? { userAgent: BROWSER } : {}) };
      const result = await handleChallengeRequest(source, body, info, options);
      const advance = chance(0.2) ? 1000 : 0;
      const reseed = result.status === 400 ? (cfg.seed * 31 + steps.length) >>> 0 : null;
      if (reseed !== null) w.reseed(reseed);
      steps.push({ rawJson: body === undefined ? null : JSON.stringify(body), bodyUndefined: body === undefined, info, expect: { status: result.status, headers: result.headers, body: JSON.parse(JSON.stringify(result.body)) }, ...w.take(), advance, reseed });
      w.advance(advance);
    }
    // Rate limiting of issuance through the HTTP layer.
    for (let k = 0; k < 22; k += 1) {
      const result = await handleChallengeRequest(source, { action: 'login' }, { ip: '9.9.9.9' }, options);
      steps.push({ rawJson: '{"action":"login"}', bodyUndefined: false, advance: 0, reseed: null, info: { ip: '9.9.9.9' }, expect: { status: result.status, headers: result.headers, body: JSON.parse(JSON.stringify(result.body)) }, ...w.take() });
    }
    httpCases.push({ kind, cfg, options, steps });
  }
}
const signalCases = [
  null, 'not-an-object', 5, [], [1], {}, { deviceId: 12345, fillTimeMs: -50, webdriver: 'yes', jsOk: 1 },
  { deviceId: 'a'.repeat(129), jsOk: true }, { deviceId: 'a'.repeat(128) }, { deviceId: '' }, { deviceId: 'dev-1', fillTimeMs: 1200, webdriver: false, jsOk: true },
  { fillTimeMs: 86_400_000 }, { fillTimeMs: 86_400_001 }, { fillTimeMs: 0 }, { fillTimeMs: 12.5 }, { fillTimeMs: '5' },
  { untrusted: true, tampered: false, hidden: true }, { untrusted: 'x', tampered: 1 }, { jsOk: false }, { deviceId: '\u{1F600}'.repeat(65) },
  { deviceId: '\u{1F600}'.repeat(64) }, { unknown: 1 },
].map((raw) => ({ raw: wire(raw) ?? null, expect: wire(parseSignals(raw)) ?? null }));
const ipCases = [];
for (const headers of [
  {}, { 'x-forwarded-for': '6.6.6.6, 7.7.7.7' }, { 'x-forwarded-for': '6.6.6.6' }, { 'x-forwarded-for': ' 7.7.7.7 ' },
  { 'x-forwarded-for': ['1.1.1.1', '2.2.2.2, 3.3.3.3'] }, { 'x-forwarded-for': '2001:db8::1' }, { 'x-forwarded-for': '1.1.1.1, 2001:db8::7' },
  { 'x-forwarded-for': '' }, { 'x-forwarded-for': '1.1.1.1,' },
]) {
  for (const trustProxy of [false, true]) {
    for (const ip of ['10.0.0.1', undefined]) {
      const req = { ...(ip === undefined ? {} : { ip }), headers };
      ipCases.push({ headers, remoteAddr: ip ?? null, trustProxy, expect: clientIp(req, { trustProxy }) });
    }
  }
}

const out = { generatedBy: 'tools/vectors-gate.mjs', t0: T0, scenarios, http: httpCases, signals: signalCases, clientIp: ipCases };
const target = resolve(here, '../tests/Fixtures/gate-vectors.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(out));
const steps = scenarios.reduce((n, sc) => n + sc.steps.length, 0);
const ops = {};
for (const sc of scenarios) for (const st of sc.steps) ops[st.op] = (ops[st.op] ?? 0) + 1;
console.log(JSON.stringify({ scenarios: scenarios.length, steps, ops, http: httpCases.reduce((n, c) => n + c.steps.length, 0), signals: signalCases.length, clientIp: ipCases.length }));
