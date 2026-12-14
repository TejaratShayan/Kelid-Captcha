// Golden vectors for the Kelid facade: issue challenges with the REAL Node library and record the
// public challenge, the store records (key -> value, byte for byte) and then valid and invalid
// solutions with Node's verdicts and observer events. Writes tests/Fixtures/kelid-vectors.json,
// consumed by tests/Kelid/NodeInteropTest.php (which loads the records into a PHP MemoryStore with
// the same secret and demands the same verdicts: a Node-issued challenge verifies in PHP).
//
//   node packages/kelid-php/tools/vectors-kelid.mjs        (needs `npm run build -w @tejaratshayan/kelid`)
//
// Also writes: "numbers" and "strings" (JSON.stringify output of random doubles and strings, for
// the PHP JsonCodec) and "answerMacs" (answers of seeded real puzzles of all 11 types with Node's
// HMAC over `puzzle.<id>.<JSON.stringify(answer)>`).
import crypto, { createHmac } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The Node server draws challenge ids, proof-of-work salts/secrets and the type from the crypto
// module; a seeded stream replaces it so the fixture is reproducible (tools/check-fixtures-fresh.mjs).
let cryptoState = 1;
const cryptoRand = () => {
  cryptoState = (cryptoState + 0x6d2b79f5) >>> 0;
  let t = cryptoState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
crypto.randomBytes = (n) => Buffer.from(Array.from({ length: n }, () => Math.floor(cryptoRand() * 256)));
crypto.randomInt = (min, max) => (max === undefined ? Math.floor(cryptoRand() * min) : min + Math.floor(cryptoRand() * (max - min)));
// The accessible challenge reduces one uint32 from getRandomValues with a rejection rule.
globalThis.crypto.getRandomValues = (buf) => {
  buf[0] = Math.floor(cryptoRand() * 4294967296);
  return buf;
};
syncBuiltinESMExports();

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '../../kelid/dist');
const { createKelid, memoryStore, solvePow } = await import(`file://${dist}/index.js`);
const puzzle = await import(`file://${dist}/puzzle/index.js`);
const { SeededRng } = await import('./lib/seeded-rng.mjs');

export const SECRET = 'test-secret-of-sufficient-length-000';
const T0 = 1_700_000_000_000;

// ---------------------------------------------------------------- fixtures (test/support.ts)
function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function humanDrag(fromX, toX, o = {}) {
  const random = seeded(o.seed ?? 7);
  const duration = o.durationMs ?? 900;
  const fromY = o.fromY ?? o.y ?? 80;
  const toY = o.toY ?? o.y ?? 80;
  const baseY = (p) => fromY + (toY - fromY) * p;
  const samples = [];
  let t = 0;
  let wobble = 0;
  while (t < duration) {
    const tau = t / duration;
    const progress = 10 * tau ** 3 - 15 * tau ** 4 + 6 * tau ** 5;
    wobble += (random() - 0.5) * 1.6;
    samples.push({
      t: Math.round(t),
      x: Math.round((fromX + (toX - fromX) * progress) * 10) / 10,
      y: Math.round((baseY(progress) + wobble) * 10) / 10,
    });
    t += 14 + random() * 5;
  }
  samples.push({ t: duration, x: toX, y: Math.round((baseY(1) + wobble) * 10) / 10 });
  return samples;
}

function humanTaps(points, seed = 3) {
  const random = seeded(seed);
  let t = 600;
  return points.map((point) => {
    t += 700 + Math.round(random() * 700);
    return { t, x: point.x, y: point.y };
  });
}

const linearScript = (fromX, toX, steps = 20, stepMs = 25) =>
  Array.from({ length: steps + 1 }, (_, i) => ({ t: i * stepMs, x: fromX + ((toX - fromX) * i) / steps, y: 80 }));

function linkDrag(from, to, seed) {
  const trace = humanDrag(from.x, to.x, { seed, fromY: from.y, toY: to.y, durationMs: 1000 });
  const first = trace[0];
  const last = trace[trace.length - 1];
  return { taps: [{ x: first.x, y: first.y }, { x: last.x, y: last.y }], input: 'pointer', trace };
}

const circle = (drag, centre, radius) =>
  drag.map((s) => ({ ...s, x: centre + radius * Math.cos(s.x / 50), y: centre + radius * Math.sin(s.x / 50) }));

function humanAnswer(type) {
  switch (type) {
    case 'slider':
      return { type, x: 182, y: 62, trace: humanDrag(20, 205, { seed: 11, fromY: 190, toY: 90 }) };
    case 'rotate':
      return { type, angle: 262, trace: circle(humanDrag(0, 100, { seed: 5, durationMs: 1200 }), 96, 60) };
    case 'icons': {
      const taps = [{ x: 62, y: 91 }, { x: 198, y: 121 }, { x: 131, y: 168 }];
      return { type, taps, trace: humanTaps(taps) };
    }
    case 'swap':
      return { type, ...linkDrag({ x: 100, y: 30 }, { x: 250, y: 170 }, 21) };
    case 'pair':
      return { type, ...linkDrag({ x: 62, y: 72 }, { x: 278, y: 178 }, 22) };
    case 'shadow':
      return { type, ...linkDrag({ x: 128, y: 188 }, { x: 222, y: 62 }, 23) };
    case 'ring':
      return { type, angle: 240, trace: circle(humanDrag(0, 100, { seed: 6, durationMs: 1100 }), 108, 50) };
    case 'gobang':
      return { type, ...linkDrag({ x: 30, y: 210 }, { x: 150, y: 30 }, 24) };
    case 'odd':
      return { type, taps: [{ x: 212, y: 109 }], input: 'pointer', trace: [{ t: 0, x: 212, y: 109 }] };
    case 'scale':
      return {
        type, scale: 1.3, input: 'keyboard',
        trace: [{ t: 0, x: 105, y: 0 }, { t: 180, x: 115, y: 0 }, { t: 360, x: 125, y: 0 }, { t: 540, x: 130, y: 0 }],
      };
    case 'keypath':
      return { type, ...linkDrag({ x: 44, y: 110 }, { x: 316, y: 176 }, 25) };
    default:
      throw new Error(type);
  }
}

const TYPES = ['slider', 'rotate', 'icons', 'swap', 'pair', 'shadow', 'ring', 'gobang', 'odd', 'scale', 'keypath'];

async function knownPuzzle(type) {
  const image = Buffer.from('png-bytes');
  const piece = Buffer.from('piece');
  const by = {
    slider: { piece, width: 320, height: 160, pieceWidth: 70, pieceHeight: 70, answer: { kind: 'slider', x: 180, y: 60, size: 70, start: { x: 6, y: 166 }, tolerance: 6 } },
    rotate: { width: 192, height: 192, answer: { kind: 'rotate', shownAngle: 100, tolerance: 10 } },
    icons: { width: 340, height: 210, count: 3, answer: { kind: 'icons', targets: [{ x: 60, y: 90 }, { x: 200, y: 120 }, { x: 130, y: 170 }], tolerance: 17 } },
    swap: { width: 360, height: 216, count: 2, columns: 5, rows: 3, answer: { kind: 'swap', columns: 5, rows: 3, tileWidth: 72, tileHeight: 72, a: { col: 1, row: 0 }, b: { col: 3, row: 2 } } },
    pair: { width: 360, height: 240, count: 2, answer: { kind: 'pair', targets: [{ x: 60, y: 70 }, { x: 280, y: 180 }], tolerance: 18 } },
    shadow: { width: 360, height: 250, count: 2, answer: { kind: 'shadow', from: { x: 130, y: 190 }, to: { x: 220, y: 60 }, fromTolerance: 19, toTolerance: 26 } },
    ring: { piece, width: 216, height: 216, pieceWidth: 124, pieceHeight: 124, answer: { kind: 'ring', shownAngle: 120, tolerance: 14 } },
    gobang: { width: 240, height: 240, count: 2, columns: 4, rows: 4, answer: { kind: 'gobang', columns: 4, rows: 4, tileWidth: 60, tileHeight: 60, from: { col: 0, row: 3 }, to: { col: 2, row: 0 } } },
    odd: { width: 360, height: 220, count: 1, answer: { kind: 'odd', target: { x: 210, y: 110 }, tolerance: 26 } },
    scale: { piece, width: 360, height: 220, pieceWidth: 128, pieceHeight: 128, answer: { kind: 'scale', targetScale: 1.3, tolerance: 0.11 } },
    keypath: { width: 360, height: 220, count: 2, answer: { kind: 'keypath', from: { x: 44, y: 110 }, to: { x: 316, y: 176 }, fromTolerance: 30, toTolerance: 30 } },
  };
  return { type, image, ...by[type] };
}

/** A solution derived from the stored answer (no trace: use with the motion check switched off). */
function answerSolution(a) {
  const centre = (cell) => ({ x: (cell.col + 0.5) * a.tileWidth, y: (cell.row + 0.5) * a.tileHeight });
  switch (a.kind) {
    case 'slider': return { type: a.kind, x: a.x, y: a.y };
    case 'rotate': case 'ring': return { type: a.kind, angle: (360 - a.shownAngle + 360) % 360 };
    case 'icons': case 'pair': return { type: a.kind, taps: a.targets };
    case 'swap': return { type: a.kind, taps: [centre(a.a), centre(a.b)] };
    case 'gobang': return { type: a.kind, taps: [centre(a.from), centre(a.to)] };
    case 'shadow': case 'keypath': return { type: a.kind, taps: [a.from, a.to] };
    case 'odd': return { type: a.kind, taps: [a.target] };
    case 'scale': return { type: a.kind, scale: a.targetScale };
    default: throw new Error(a.kind);
  }
}

/** A surely wrong solution of the same shape. */
function spoil(solution) {
  const s = { ...solution };
  if (s.x !== undefined) s.x += 100;
  if (s.y !== undefined) s.y += 70;
  if (s.angle !== undefined) s.angle += 90;
  if (s.scale !== undefined) s.scale = 0.3;
  if (s.taps !== undefined) s.taps = s.taps.map(() => ({ x: 1, y: 1 }));
  return s;
}

// ---------------------------------------------------------------- scenario machinery
const cases = [];
let solveCounter = 0;

/** Every solve gets its own timing: otherwise the replay check would refuse the second one. */
function drifted(trace) {
  solveCounter += 1;
  let drift = 0;
  const seedRandom = seeded(solveCounter * 7919);
  return trace?.map((sample, index) => {
    if (index > 0) drift += Math.floor(seedRandom() * 3);
    return { ...sample, t: sample.t + drift };
  });
}

function solveFake(challenge, overrides = {}) {
  const powNumber = challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0);
  if (challenge.type === undefined) return { id: challenge.id, powNumber, ...overrides };
  const answer = humanAnswer(challenge.type);
  const trace = drifted(answer.trace);
  return { id: challenge.id, powNumber, ...answer, ...(trace !== undefined && { trace }), ...overrides };
}

let pointerSeed = 100;
function pointerAnswer(overrides = {}) {
  pointerSeed += 1;
  const trace = humanDrag(8, 140, { seed: pointerSeed, y: 28, durationMs: 700 });
  const last = trace[trace.length - 1];
  return {
    type: 'checkbox', input: 'pointer', click: { x: last.x, y: last.y }, box: { width: 300, height: 56 },
    elapsedMs: 2500, trace, ...overrides,
  };
}
const keyboardAnswer = () => ({
  type: 'checkbox', input: 'keyboard', click: { x: 150, y: 28 }, box: { width: 300, height: 56 }, elapsedMs: 2500,
});
function solveBox(challenge, answer = pointerAnswer(), overrides = {}) {
  const powNumber = challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0);
  return { id: challenge.id, powNumber, ...answer, ...overrides };
}

/**
 * Runs one scenario in a fresh world. `phpOptions` are the options PHP must be configured with
 * (the subset of KelidOptions that matters for judging).
 */
async function scenario(name, { node = {}, php = {}, real = false } = {}, body) {
  let now = T0;
  const clock = () => now;
  const store = memoryStore({ clock });
  const events = [];
  const options = {
    secret: SECRET, store, clock, pow: { difficulty: 300 },
    onEvent: (event) => events.push(event),
    ...(real ? { trace: false, minSolveMs: 0, ...node } : { puzzleSource: knownPuzzle, ...node }),
  };
  const kelid = createKelid(options);
  const record = {
    name,
    options: {
      ttlSeconds: kelid.ttlSeconds, minSolveMs: options.minSolveMs ?? 800, checkbox: options.checkbox !== undefined && options.checkbox !== false,
      checkboxMinElapsedMs: typeof options.checkbox === 'object' ? (options.checkbox.minElapsedMs ?? 400) : 400,
      trace: options.trace !== false, minDragDurationMs: options.trace?.limits?.minDragDurationMs ?? null,
      detectTraceReplay: options.trace !== false && options.trace?.detectReplay !== false,
      accessible: options.accessible === true, powDifficulty: 300, ...php,
    },
    issued: [],
    steps: [],
  };
  const world = {
    kelid, store, clock,
    get now() { return now; },
    set(ms) { now = ms; },
    advance(ms) { now += ms; },
    async issue(request, { tamper } = {}) {
      const challenge = await kelid.challenge(request);
      const key = `challenge:${challenge.id}`;
      let value = await store.get(key);
      if (tamper !== undefined) {
        value = tamper(value);
        await store.set(key, value, kelid.ttlSeconds);
      }
      // Real pictures are large and not compared: keep their size only.
      const shown = real
        ? Object.fromEntries(Object.entries(challenge).map(([k, v]) => [k, (k === 'image' || k === 'piece') ? `<png ${v.length} chars>` : v]))
        : challenge;
      record.issued.push({ atMs: now, request, challenge: shown, key, value, ttlSeconds: kelid.ttlSeconds });
      return challenge;
    },
    async stored(challenge) {
      return JSON.parse(record.issued.find((i) => i.challenge.id === challenge.id).value);
    },
    async verify(solution, context, note = '') {
      const before = events.length;
      const verdict = await kelid.verify(solution, context);
      const p = verdict.ok ? verdict.proof : undefined;
      record.steps.push({
        atMs: now, note, solution, context,
        expect: {
          ok: verdict.ok,
          reason: verdict.ok ? null : verdict.reason,
          proof: p === undefined ? null : {
            action: p.action, level: p.level, type: p.type ?? null, bindTo: p.bindTo ?? null,
            verifiedAt: p.verifiedAt, accessible: p.accessible, input: p.input ?? null,
          },
          events: events.slice(before),
        },
      });
      return verdict;
    },
  };
  await body(world);
  cases.push(record);
}

const ctx = (extra = {}) => ({ action: 'login', ...extra });
const BOX = (extra = {}) => ctx({ required: 'checkbox', ...extra });

// ---------------------------------------------------------------- puzzles with known answers
for (const type of TYPES) {
  await scenario(`fake ${type}: human answer is accepted, a wrong one is refused and burns the challenge`, {}, async (w) => {
    const good = await w.issue({ action: 'login', type });
    w.advance(5000);
    await w.verify(solveFake(good), ctx(), 'human');
    const bad = await w.issue({ action: 'login', type });
    w.advance(5000);
    const solved = solveFake(bad);
    await w.verify({ ...solved, ...spoil(solved) }, ctx(), 'wrong answer');
    await w.verify(solved, ctx(), 'the burned challenge');
  });
}

await scenario('fake: expiry, unknown id, replay and the clock boundary', {}, async (w) => {
  const a = await w.issue({ action: 'login', type: 'icons' });
  w.advance(121_000);
  await w.verify(solveFake(a), ctx(), 'lapsed');
  const b = await w.issue({ action: 'login', type: 'icons' });
  w.advance(119_999);
  await w.verify(solveFake(b), ctx(), 'one ms before the ttl');
  const c = await w.issue({ action: 'login', type: 'icons' });
  w.advance(120_000);
  await w.verify(solveFake(c), ctx(), 'exactly at the ttl');
  await w.verify({ id: 'a'.repeat(32), powNumber: 0 }, ctx(), 'unknown id');
  const d = await w.issue({ action: 'login', type: 'rotate' });
  w.advance(5000);
  const s = solveFake(d);
  await w.verify(s, ctx(), 'first');
  await w.verify(s, ctx(), 'replay of the same solution');
});

await scenario('fake: too fast and the minSolveMs boundary', {}, async (w) => {
  for (const wait of [100, 799, 800, 801]) {
    const c = await w.issue({ action: 'login', type: 'rotate' });
    w.advance(wait);
    await w.verify(solveFake(c), ctx(), `after ${wait} ms`);
  }
});

await scenario('fake: minSolveMs 0 accepts an immediate answer', { node: { minSolveMs: 0 } }, async (w) => {
  const c = await w.issue({ action: 'login', type: 'rotate' });
  await w.verify(solveFake(c), ctx(), 'immediately');
});

await scenario('fake: action and binding', {}, async (w) => {
  const bound = await w.issue({ action: 'login', bindTo: 'device-1', type: 'rotate' });
  w.advance(5000);
  const s = solveFake(bound);
  await w.verify(s, ctx({ bindTo: 'device-2' }), 'other binding');
  await w.verify(s, ctx({ bindTo: 'device-1' }), 'consumed by the mismatch');
  const again = await w.issue({ action: 'login', bindTo: 'device-1', type: 'rotate' });
  w.advance(5000);
  await w.verify(solveFake(again), { action: 'signup', bindTo: 'device-1' }, 'other action');
  const third = await w.issue({ action: 'login', bindTo: 'device-1', type: 'rotate' });
  w.advance(5000);
  await w.verify(solveFake(third), ctx(), 'no binding presented');
  const ok = await w.issue({ action: 'login', bindTo: 'device-1', type: 'rotate' });
  w.advance(5000);
  await w.verify(solveFake(ok), ctx({ bindTo: 'device-1' }), 'right binding');
  const unbound = await w.issue({ action: 'login', type: 'rotate' });
  w.advance(5000);
  await w.verify(solveFake(unbound), ctx({ bindTo: 'device-1' }), 'binding presented but none issued');
});

await scenario('fake: proof of work', {}, async (w) => {
  for (const delta of [1, -1, 100_000]) {
    const c = await w.issue({ action: 'login', type: 'rotate' });
    w.advance(5000);
    const s = solveFake(c);
    await w.verify({ ...s, powNumber: Math.max(0, s.powNumber + delta) }, ctx(), `pow ${delta}`);
  }
  const c = await w.issue({ action: 'login', type: 'rotate', powDifficulty: 5000 });
  w.advance(5000);
  await w.verify(solveFake(c), ctx(), 'per challenge difficulty');
  const d = await w.issue({ action: 'login', type: 'rotate' });
  w.advance(5000);
  await w.verify({ ...solveFake(d), powNumber: 301 }, ctx(), 'above maxNumber');
});

await scenario('fake: pow switched off', { node: { pow: false }, php: { powDifficulty: false } }, async (w) => {
  const c = await w.issue({ action: 'login', type: 'rotate' });
  w.advance(5000);
  await w.verify(solveFake(c), ctx(), 'no proof of work');
});

await scenario('fake: levels', {}, async (w) => {
  const light = await w.issue({ action: 'a', level: 'pow' });
  w.advance(5000);
  await w.verify(solveFake(light), { action: 'a' }, 'pow challenge, captcha required');
  const light2 = await w.issue({ action: 'a', level: 'pow' });
  await w.verify(solveFake(light2), { action: 'a', required: 'pow' }, 'pow challenge, pow required');
  const light3 = await w.issue({ action: 'a', level: 'pow' });
  await w.verify({ ...solveFake(light3), powNumber: 1_000 }, { action: 'a', required: 'pow' }, 'wrong pow');
  const puzzle = await w.issue({ action: 'a', type: 'rotate' });
  w.advance(5000);
  await w.verify(solveFake(puzzle), { action: 'a', required: 'pow' }, 'puzzle satisfies pow');
});

await scenario('fake: tampered store records', {}, async (w) => {
  const edit = (fn) => (value) => { const r = JSON.parse(value); fn(r); return JSON.stringify(r); };
  const variants = {
    'answer changed': edit((r) => { r.puzzle.shownAngle = 0; }),
    'mac changed': edit((r) => { r.puzzleMac = (r.puzzleMac[0] === 'a' ? 'b' : 'a') + r.puzzleMac.slice(1); }),
    'mac removed': edit((r) => { r.puzzleMac = null; }),
    'puzzle removed': edit((r) => { r.puzzle = null; }),
    'pow difficulty changed': edit((r) => { r.pow.maxNumber = 1_000_000; }),
    'pow signature changed': edit((r) => { r.pow.signature = '0'.repeat(64); }),
    'action changed': edit((r) => { r.action = 'signup'; }),
    'issuedAt moved back': edit((r) => { r.issuedAtMs -= 60_000; }),
  };
  for (const [name, tamper] of Object.entries(variants)) {
    const c = await w.issue({ action: 'login', type: 'rotate' }, { tamper });
    w.advance(5000);
    await w.verify(solveFake(c), ctx(), name);
  }
});

await scenario('fake: type mismatch and trace findings', {}, async (w) => {
  const a = await w.issue({ action: 'login', type: 'slider' });
  w.advance(5000);
  await w.verify({ ...solveFake(a), type: 'rotate' }, ctx(), 'type rotate for a slider');
  const b = await w.issue({ action: 'login', type: 'slider' });
  w.advance(5000);
  await w.verify(solveFake(b, { trace: [] }), ctx(), 'empty trace');
  const c = await w.issue({ action: 'login', type: 'slider' });
  w.advance(5000);
  await w.verify(solveFake(c, { trace: linearScript(20, 205) }), ctx(), 'scripted straight line');
  const d = await w.issue({ action: 'login', type: 'slider' });
  w.advance(5000);
  await w.verify(solveFake(d, { trace: undefined }), ctx(), 'no trace');
  const e = await w.issue({ action: 'login', type: 'rotate' });
  w.advance(5000);
  await w.verify(solveFake(e, { angle: 100 }), ctx(), 'rotate with the shown angle itself');
  const f = await w.issue({ action: 'login', type: 'scale' });
  w.advance(5000);
  await w.verify(solveFake(f, { input: 'keyboard', trace: [{ t: 0, x: 105, y: 0 }] }), ctx(), 'one key sample');
});

await scenario('fake: trace replay (pointer, shifted, keyboard) and its switch', {}, async (w) => {
  const first = await w.issue({ action: 'login', type: 'slider' });
  w.advance(2000);
  const s1 = solveFake(first);
  await w.verify(s1, ctx(), 'first drag');
  const second = await w.issue({ action: 'login', type: 'slider' });
  w.advance(2000);
  await w.verify(solveFake(second, { trace: s1.trace }), ctx(), 'same drag again');
  const third = await w.issue({ action: 'login', type: 'slider' });
  w.advance(2000);
  const shifted = s1.trace.map((s) => ({ t: s.t + 37, x: s.x + 11, y: s.y - 6 }));
  await w.verify(solveFake(third, { trace: shifted }), ctx(), 'shifted drag');
  const k1 = await w.issue({ action: 'login', type: 'scale' });
  const ks = solveFake(k1);
  w.advance(2000);
  await w.verify(ks, ctx(), 'keyboard first');
  const k2 = await w.issue({ action: 'login', type: 'scale' });
  w.advance(2000);
  await w.verify(solveFake(k2, { trace: ks.trace }), ctx(), 'keyboard again');
  w.advance(601_000);
  const k3 = await w.issue({ action: 'login', type: 'scale' });
  w.advance(2000);
  await w.verify(solveFake(k3, { trace: ks.trace }), ctx(), 'after the replay memory expired');
});

await scenario('fake: trace replay detection off', { node: { trace: { detectReplay: false } } }, async (w) => {
  const first = await w.issue({ action: 'login', type: 'slider' });
  w.advance(2000);
  const s1 = solveFake(first);
  await w.verify(s1, ctx(), 'first');
  const second = await w.issue({ action: 'login', type: 'slider' });
  w.advance(2000);
  await w.verify(solveFake(second, { trace: s1.trace }), ctx(), 'same drag again is fine');
});

await scenario('fake: motion check off', { node: { trace: false } }, async (w) => {
  const c = await w.issue({ action: 'login', type: 'rotate' });
  w.advance(5000);
  await w.verify(solveFake(c, { trace: [] }), ctx(), 'empty trace accepted');
  const d = await w.issue({ action: 'login', type: 'slider' });
  w.advance(5000);
  await w.verify(solveFake(d, { trace: undefined }), ctx(), 'no trace accepted');
});

await scenario('fake: strict motion limits', { node: { trace: { limits: { minDragDurationMs: 60_000 } } } }, async (w) => {
  const c = await w.issue({ action: 'login', type: 'rotate' });
  w.advance(5000);
  await w.verify(solveFake(c), ctx(), 'too short a drag for the limit');
});

await scenario('malformed solutions never reach the store', {}, async (w) => {
  const id = 'a'.repeat(32);
  const garbage = [
    ['not an object', 'nope'], ['null', null], ['number', 5], ['list', [1, 2]], ['empty', {}],
    ['short id', { id: 'x' }], ['upper-case id', { id: 'A'.repeat(32) }], ['id with newline', { id: `${id}\n` }],
    ['taps string', { id, taps: 'x' }], ['seven taps', { id, taps: Array.from({ length: 7 }, () => ({ x: 1, y: 1 })) }],
    ['x out of range', { id, x: 4001 }], ['angle out of range', { id, angle: 721 }], ['scale out of range', { id, scale: 3.1 }],
    ['negative pow', { id, powNumber: -1 }], ['fractional pow', { id, powNumber: 1.5 }], ['string pow', { id, powNumber: '5' }],
    ['unknown type', { id, type: 'nope' }], ['unknown input', { id, input: 'gamepad' }],
    ['trace of 401', { id, trace: Array.from({ length: 401 }, (_, t) => ({ t, x: 1, y: 1 })) }],
    ['trace fractional t', { id, trace: [{ t: 0.5, x: 1, y: 1 }] }], ['text of 129', { id, text: 'a'.repeat(129) }],
    ['box too small', { id, box: { width: 2, height: 56 } }], ['elapsed negative', { id, elapsedMs: -1 }],
  ];
  for (const [note, solution] of garbage) await w.verify(solution, ctx(), note);
  await w.verify({ id, powNumber: 5.0 }, ctx(), 'integral float pow number, unknown id');
});

// ---------------------------------------------------------------- accessible
await scenario('accessible challenge', { node: { accessible: true, locale: 'fa' }, php: { accessible: true } }, async (w) => {
  const read = async (c) => (await w.stored(c)).puzzle.expected;
  const a = await w.issue({ action: 'login', accessible: true });
  const fast = { id: a.id, powNumber: solvePow(a.pow), text: await read(a), input: 'keyboard' };
  await w.verify(fast, ctx(), 'too fast');
  const b = await w.issue({ action: 'login', accessible: true });
  const persian = `  ${(await read(b)).toUpperCase().replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])}  `;
  w.advance(2000);
  await w.verify({ id: b.id, powNumber: solvePow(b.pow), text: persian, input: 'keyboard' }, ctx(), 'Persian digits, upper case, spaces');
  const c = await w.issue({ action: 'login', accessible: true });
  w.advance(2000);
  await w.verify({ id: c.id, powNumber: solvePow(c.pow), text: 'definitely wrong', input: 'keyboard' }, ctx(), 'wrong text');
  const d = await w.issue({ action: 'login', accessible: true });
  w.advance(2000);
  await w.verify({ id: d.id, powNumber: solvePow(d.pow), input: 'keyboard' }, ctx(), 'no text');
  const e = await w.issue({ action: 'login', accessible: true });
  w.advance(2000);
  await w.verify({ id: e.id, powNumber: 0, text: await read(e) }, ctx(), 'wrong pow');
  const f = await w.issue({ action: 'login', accessible: true });
  w.advance(2000);
  await w.verify({ id: f.id, powNumber: solvePow(f.pow), text: await read(f), type: 'rotate' }, ctx(), 'type is not checked for accessible');
});

// ---------------------------------------------------------------- checkbox
const checkboxWorld = { node: { checkbox: true } };

await scenario('checkbox: passes', checkboxWorld, async (w) => {
  const a = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(a), BOX(), 'pointer');
  for (const input of ['keyboard', 'touch']) {
    const c = await w.issue({ action: 'login', level: 'checkbox' });
    w.advance(3000);
    await w.verify(solveBox(c, { ...keyboardAnswer(), input }), BOX(), input);
  }
  const d = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(4000);
  await w.verify(solveBox(d, { ...keyboardAnswer(), click: { x: 300, y: 56 }, elapsedMs: 5000 }), BOX(), 'edge click, slack of one second');
  const e = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(4000);
  await w.verify(solveBox(e, { ...keyboardAnswer(), elapsedMs: 5001 }), BOX(), 'claim beyond the slack');
});

await scenario('checkbox: escalations', checkboxWorld, async (w) => {
  const a = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(300);
  await w.verify(solveBox(a, pointerAnswer({ elapsedMs: 250 })), BOX(), 'client claims too fast');
  const b = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(100);
  await w.verify(solveBox(b, pointerAnswer({ elapsedMs: 900 })), BOX(), 'server saw too fast');
  const c = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  const line = linearScript(8, 140, 20, 25).map((s) => ({ ...s, y: 28 }));
  const last = line[line.length - 1];
  await w.verify(solveBox(c, pointerAnswer({ trace: line, click: { x: last.x, y: last.y } })), BOX(), 'straight line');
  const d = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(d, pointerAnswer({ trace: undefined })), BOX(), 'no trace');
  const e = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(e, pointerAnswer({ trace: humanDrag(8, 140, { seed: 3, durationMs: 700 }).slice(0, 5) })), BOX(), 'five samples');
  const f = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(f, pointerAnswer({ click: { x: 250, y: 40 } })), BOX(), 'approach does not end at the click');
});

await scenario('checkbox: minimum elapsed time configured', { node: { checkbox: { minElapsedMs: 3000 } }, php: { checkboxMinElapsedMs: 3000 } }, async (w) => {
  const a = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(2800);
  await w.verify(solveBox(a, pointerAnswer({ elapsedMs: 2700 })), BOX(), 'below the configured minimum');
  const b = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3500);
  await w.verify(solveBox(b, pointerAnswer({ elapsedMs: 3200 })), BOX(), 'above the configured minimum');
});

await scenario('checkbox: replay of an approach trace, also after an escalation', checkboxWorld, async (w) => {
  const answer = pointerAnswer();
  const first = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(first, answer), BOX(), 'first use');
  const second = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(second, answer), BOX(), 'replayed');
  const burned = pointerAnswer({ elapsedMs: 100 });
  const third = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(third, burned), BOX(), 'escalated, burns the trace');
  const fourth = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(fourth, burned), BOX(), 'replay of the burned trace');
});

await scenario('checkbox: impossible claims and level rules', checkboxWorld, async (w) => {
  const cases2 = [
    ['click outside', { click: { x: 400, y: 20 } }], ['click above', { click: { x: 20, y: -3 } }],
    ['elapsed beyond the ttl', { elapsedMs: 130_000 }], ['elapsed beyond what the server saw', { elapsedMs: 60_000 }],
    ['puzzle type for a checkbox', { type: 'slider' }], ['no click', { click: undefined }], ['no box', { box: undefined }],
    ['no elapsed', { elapsedMs: undefined }], ['no input', { input: undefined }],
  ];
  for (const [note, overrides] of cases2) {
    const c = await w.issue({ action: 'login', level: 'checkbox' });
    w.advance(3000);
    await w.verify(solveBox(c, pointerAnswer(), overrides), BOX(), note);
  }
  const d = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  const good = solveBox(d);
  await w.verify({ ...good, powNumber: good.powNumber === 0 ? 1 : 0 }, BOX(), 'wrong proof of work');
  const e = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(e), { action: 'login', required: 'captcha' }, 'checkbox does not satisfy captcha');
  const f = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(3000);
  await w.verify(solveBox(f), { action: 'login' }, 'checkbox, default requirement');
  const g = await w.issue({ action: 'login', type: 'slider' });
  w.advance(3000);
  await w.verify(solveFake(g), BOX(), 'a puzzle satisfies a checkbox requirement');
  const h = await w.issue({ action: 'login', level: 'checkbox', bindTo: 'dev:a' });
  w.advance(3000);
  await w.verify(solveBox(h), BOX({ bindTo: 'dev:b' }), 'other binding');
  const i = await w.issue({ action: 'login', level: 'checkbox' });
  w.advance(121_000);
  await w.verify(solveBox(i), BOX(), 'lapsed');
  const j = await w.issue({ action: 'login', level: 'pow' });
  w.advance(3000);
  await w.verify(solveBox(j, {}), BOX(), 'pow challenge does not satisfy checkbox');
});

await scenario('checkbox: soft context', checkboxWorld, async (w) => {
  const run = async (issued, presented, note) => {
    const c = await w.issue({ action: 'login', level: 'checkbox', softContext: issued });
    w.advance(3000);
    await w.verify(solveBox(c), BOX({ softContext: presented }), note);
  };
  await run(['net-a', 'agent-a'], ['net-a', 'agent-a'], 'same');
  await run(['net-a', 'agent-a'], ['net-b', 'agent-a'], 'network changed');
  await run(['net-a', 'agent-a'], ['net-a', 'agent-b'], 'agent changed');
  await run(['net-a', 'agent-a'], undefined, 'nothing presented');
  await run(['net-a', 'agent-a'], ['net-a'], 'second part missing');
  await run(['', 'agent-a'], ['whatever', 'agent-a'], 'unknown part not compared');
  await run(['', ''], [], 'nothing known');
  await run(['', 'agent-a'], ['x', 'other'], 'known part differs');
  await run(Array.from({ length: 10 }, (_, i) => `p${i}`), Array.from({ length: 10 }, (_, i) => `p${i}`), 'ten parts, eight kept');
  await run(Array.from({ length: 10 }, (_, i) => `p${i}`), [...Array.from({ length: 8 }, (_, i) => `p${i}`), 'changed', 'changed'], 'changes beyond the eighth part are ignored');
  const d = await w.issue({ action: 'login', type: 'rotate', softContext: ['a'] });
  w.advance(3000);
  await w.verify(solveFake(d), ctx({ softContext: ['b'] }), 'soft context on a puzzle is ignored');
});

// ---------------------------------------------------------------- real generator
for (const type of TYPES) {
  await scenario(`real ${type}: the real drawing, answer from the store record`, { real: true, node: { minSolveMs: 0 } }, async (w) => {
    const good = await w.issue({ action: 'login', type });
    const record = await w.stored(good);
    const pow = good.pow === undefined ? 0 : solvePow(good.pow);
    await w.verify({ id: good.id, powNumber: pow, ...answerSolution(record.puzzle) }, ctx(), 'right answer');
    const bad = await w.issue({ action: 'login', type });
    const record2 = await w.stored(bad);
    await w.verify({ id: bad.id, powNumber: solvePow(bad.pow), ...spoil(answerSolution(record2.puzzle)) }, ctx(), 'wrong answer');
    const edge = await w.issue({ action: 'login', type });
    const record3 = await w.stored(edge);
    w.advance(121_000);
    await w.verify({ id: edge.id, powNumber: solvePow(edge.pow), ...answerSolution(record3.puzzle) }, ctx(), 'lapsed');
  });
}

// ---------------------------------------------------------------- JSON numbers, strings, answer MACs
const mulberry = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
};
const hexOf = (value) => {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return view.getBigUint64(0).toString(16).padStart(16, '0');
};

const numbers = [];
const pushNumber = (v) => numbers.push({ bits: hexOf(v), json: JSON.stringify(v) });
for (const v of [0, -0, 1, -1, 0.1, 0.2, 0.1 + 0.2, 1 / 3, 2 / 3, 1e20, 1e21, 1.5e21, 123456789012345680000, 1e-6, 1e-7, 1.5e-7,
  5e-324, 1.7976931348623157e308, 2.2250738585072014e-308, 2 ** 53, 2 ** 53 + 2, 2 ** 63, 2 ** 64, 2 ** -1074, 2 ** -1022,
  Math.PI, Math.E, Number.EPSILON, 0.000001234, 100.25, 1e300, 1e-300, 4.35, 0.07, 1.005, 8.41, 1.45, 5e-7, 123e-20, 999999999999999900000,
  1e22, 1.2345e-5, NaN, Infinity, -Infinity]) pushNumber(v);
{
  const r = mulberry(0xc0ffee);
  const view = new DataView(new ArrayBuffer(8));
  for (let i = 0; i < 2500; i += 1) {
    view.setUint32(0, r());
    view.setUint32(4, r());
    const v = view.getFloat64(0);
    if (Number.isFinite(v)) pushNumber(v);
  }
  for (let i = 0; i < 1500; i += 1) {
    // Human-scale numbers: pixels, tolerances, scales and angles with few digits.
    // Powers of ten come from parsed literals (`1e-5`), which are correctly rounded everywhere: V8's
    // `10 ** n` uses the platform's pow and can differ in the last bit between Windows and Linux.
    const ten = (n) => Number(`1e${n}`);
    const base = (r() / 0x1_0000_0000) * 1000;
    pushNumber(Math.round(base * ten(i % 4)) / ten(i % 4));
    pushNumber(base);
    pushNumber(base * ten(-(i % 12)));
    pushNumber(base * ten(i % 24));
  }
}

const strings = [];
const pushString = (s) => strings.push({ value: s, json: JSON.stringify(s) });
for (const s of ['', 'abc', 'a/b', 'a"b\\c', '\b\f\n\r\t', '\u0001\u001f\u007f', 'é', 'سلام', '日本', '\u{1F600}', '  ', '<a href=\'x\'>&</a>', '\u0000', '­​﻿', 'x'.repeat(300)]) pushString(s);
{
  const r = mulberry(0xbadf00d);
  for (let i = 0; i < 300; i += 1) {
    let s = '';
    const n = 1 + (r() % 12);
    for (let k = 0; k < n; k += 1) {
      const pick = r() % 4;
      const cp = pick === 0 ? r() % 0x80 : pick === 1 ? r() % 0x800 : pick === 2 ? 0x800 + (r() % 0xf000) : 0x10000 + (r() % 0xfffff);
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      s += String.fromCodePoint(cp);
    }
    pushString(s);
  }
}

const answerMacs = [];
{
  const gens = {
    slider: puzzle.generateSlider, rotate: puzzle.generateRotate, swap: puzzle.generateSwap, pair: puzzle.generatePair,
    shadow: puzzle.generateShadow, ring: puzzle.generateRing, gobang: puzzle.generateGobang, odd: puzzle.generateOdd,
    scale: puzzle.generateScale, keypath: puzzle.generateKeypath, icons: (rng, locale) => puzzle.generateIcons(rng, locale),
  };
  const derived = puzzle.deriveStyle('fixed-test-style-secret-0123456789');
  for (const type of TYPES) {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      for (const [styleName, style] of [['default', puzzle.DEFAULT_STYLE], ['derived', derived]]) {
        const made = gens[type](new SeededRng(seed, style), seed % 2 === 0 ? 'fa' : 'en');
        const id = Array.from({ length: 32 }, (_, i) => ((seed * 7 + i * 3 + type.length) % 16).toString(16)).join('');
        const json = JSON.stringify(made.answer);
        answerMacs.push({
          type, seed, style: styleName, id, answerJson: json,
          mac: createHmac('sha256', Buffer.from(SECRET)).update(`puzzle.${id}.${json}`).digest('hex'),
        });
      }
    }
  }
}

const out = resolve(here, '../tests/Fixtures/kelid-vectors.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify({ secret: SECRET, cases, numbers, strings, answerMacs })}\n`);
const steps = cases.reduce((n, c) => n + c.steps.length, 0);
console.log(`wrote ${out}: ${cases.length} cases, ${steps} verifications, ${numbers.length} numbers, ${strings.length} strings, ${answerMacs.length} answer MACs`);
