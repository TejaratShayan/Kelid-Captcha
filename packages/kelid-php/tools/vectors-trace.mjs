// Golden vectors for the trace check, the answer check and the accessible-answer normalisation.
// Feeds scripted and adversarial inputs to the real Node code and writes inputs plus Node's
// results to tests/Fixtures/trace-answer-vectors.json (consumed by tests/Motion/TraceVectorsTest.php).
//
//   node packages/kelid-php/tools/vectors-trace.mjs            (needs `npm run build -w @tejaratshayan/kelid`)
//
// Non-finite numbers are written as the strings "NaN", "Infinity", "-Infinity" in numeric fields.
// Timestamps `t` are always integers: the PHP TraceSample keeps `t` as int.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '../../kelid/dist/puzzle');
const { checkTrace, TRACE_LIMITS } = await import(`file://${dist}/trace-check.js`);
const { isPuzzleAnswerCorrect, angleDistance } = await import(`file://${dist}/answer-check.js`);
const { normalizeAccessibleAnswer } = await import(`file://${dist}/accessible.js`);

// ---- deterministic randomness (mulberry32) ----
let state = 0x5eed;
const random = () => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (lo, hi) => lo + random() * (hi - lo);
const int = (lo, hi) => Math.floor(between(lo, hi + 1));
const pick = (list) => list[int(0, list.length - 1)];
const seeded = (seed) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
};

// ---- trace builders (the fixtures of test/trace-fixtures.ts) ----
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
const keysTrace = (xs, gap = 130, t0 = 200, y = 0) => xs.map((x, i) => ({ t: t0 + i * gap + (i % 3) * 7, x, y }));

// ---- encoding ----
const enc = (value) =>
  JSON.parse(
    JSON.stringify(value, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v)),
  );

const cases = [];
const addTrace = (input, limits) => {
  let result;
  try {
    result = checkTrace(input, limits ? { ...TRACE_LIMITS, ...limits } : undefined);
  } catch (error) {
    result = `THROWS:${error.constructor.name}`;
  }
  cases.push({ kind: 'trace', input: enc(input), ...(limits ? { limits } : {}), expected: result });
};

const PIECE = { size: 70, startX: 6, startY: 206 };
const slider = (trace, o = {}) => ({ type: 'slider', input: 'pointer', trace, x: 180, y: 60, piece: PIECE, ...o });

// ---- 1. human drags (slider) with varied seeds, durations, claims ----
for (let seed = 1; seed <= 60; seed += 1) {
  const trace = humanDrag(30, 215, { seed, fromY: 230, toY: 95, durationMs: 300 + seed * 40 });
  addTrace(slider(trace));
  addTrace(slider(trace, { x: 180 + int(-30, 30), y: 60 + int(-30, 30) }));
  addTrace(slider(trace, { x: 215 - 70 + int(-12, 12), y: 95 - 35 + int(-12, 12) }));
}
// ---- 2. mutations of drags ----
const baseDrag = (seed) => humanDrag(30, 215, { seed, fromY: 230, toY: 95, durationMs: 700 });
for (let seed = 1; seed <= 40; seed += 1) {
  const base = baseDrag(seed);
  addTrace(slider(base.map((s, i) => ({ ...s, t: i * 16 })))); // metronome
  const first = base[0];
  const last = base[base.length - 1];
  addTrace(
    slider(
      base.map((s) => {
        const p = (s.x - first.x) / (last.x - first.x);
        return { ...s, y: first.y + (last.y - first.y) * p };
      }),
    ),
  ); // ruler
  const fast = base.map((s) => ({ ...s }));
  fast[int(1, fast.length - 2)].x += int(500, 4000);
  addTrace(slider(fast));
  const back = base.map((s) => ({ ...s }));
  back[int(1, back.length - 1)].t = int(0, 5);
  addTrace(slider(back));
  addTrace(slider(base.map((s) => ({ ...s, t: s.t - int(1, 200) })))); // negative t
  addTrace(slider(base.slice(0, int(1, 9)))); // few
  addTrace(slider(base.map((s) => ({ ...s, t: Math.floor(s.t / 6) })))); // too fast / zero dt
  addTrace(slider(base.map((s) => ({ ...s, t: s.t * 400 })))); // too slow
  const zero = base.map((s) => ({ ...s }));
  for (let i = 0; i < zero.length; i += int(2, 4)) if (i > 0) zero[i].t = zero[i - 1].t;
  addTrace(slider(zero));
  const tele = base.map((s) => ({ ...s }));
  const ti = int(2, tele.length - 2);
  tele[ti].t = tele[ti - 1].t;
  tele[ti].x += int(10, 60);
  addTrace(slider(tele));
}
// constant speed, with and without noise
for (let n = 0; n < 30; n += 1) {
  const noise = n % 3;
  addTrace(slider(linearScript(30, 215, int(8, 40), int(10, 60)).map((s, i) => ({ ...s, y: 230 - i * 6.75 + (i % 3) * noise }))));
}
// huge / non-finite / weird
const big = baseDrag(3);
for (const bad of [Number.NaN, Infinity, -Infinity]) {
  for (const field of ['x', 'y']) {
    const copy = big.map((s) => ({ ...s }));
    copy[int(0, copy.length - 1)][field] = bad;
    addTrace(slider(copy));
  }
}
addTrace(slider(big.map((s) => ({ ...s, x: s.x * 1e300 }))));
addTrace(slider(big.map((s) => ({ ...s, x: s.x * 1e-300, y: s.y * 1e-300 }))));
addTrace(slider(big.map((s) => ({ ...s, y: 5e-324 * s.t }))));
addTrace(slider(big.map((s) => ({ ...s, x: 1e308 * (s.t % 2 ? 1 : -1) }))));
addTrace(slider([]));
addTrace(slider(undefined));
addTrace(slider(undefined, { trace: undefined }));
addTrace(slider([{ t: 0, x: 1, y: 1 }]));
addTrace({ type: 'slider', input: 'pointer', trace: baseDrag(2) }); // no claim
addTrace({ type: 'slider', input: 'pointer', trace: baseDrag(2), x: 180, y: 60 }); // no piece
addTrace({ type: 'rotate', input: 'pointer', trace: baseDrag(2) });
addTrace({ type: 'ring', input: 'touch', trace: baseDrag(4) });
addTrace({ type: 'scale', input: 'pointer', trace: baseDrag(5) });
// 400 and 401 samples
const many = (n, gap, jitter) =>
  Array.from({ length: n }, (_, i) => ({
    t: i * gap + (jitter ? (i * 7) % 5 : 0),
    x: 30 + i * 0.45 + Math.sin(i * 1.3) * (jitter ? 2 : 0),
    y: 200 - i * 0.3 + Math.cos(i * 0.9) * (jitter ? 3 : 0),
  }));
for (const n of [399, 400, 401, 1000]) {
  addTrace(slider(many(n, 20, true), { x: 150, y: 80 }));
  addTrace(slider(many(n, 20, false), { x: 150, y: 80 }));
  addTrace(slider(many(n, 5, true), { x: 150, y: 80 }));
  addTrace({ type: 'rotate', input: 'pointer', trace: many(n, 20, true) });
  addTrace({ type: 'rotate', input: 'keyboard', trace: many(n, 20, true), angle: 10 });
}
// speed exactly at / around the limit; durations exactly at the limit
for (const [dx, dt] of [[10, 1], [10.0000001, 1], [9.9999999, 1], [20, 2], [30, 3], [100, 10], [11, 1]]) {
  const trace = Array.from({ length: 30 }, (_, i) => ({ t: i * 15 + (i % 2) * 3, x: i * dx * 15 / dt * 1.0 + (i % 5), y: (i * 7) % 11 }));
  addTrace(slider(trace, { x: 100, y: 5 }));
  const sparse = Array.from({ length: 12 }, (_, i) => ({ t: i * dt * 30 + i * i, x: i * dx * 30 + (i % 3), y: (i * 5) % 7 }));
  addTrace({ type: 'rotate', input: 'pointer', trace: sparse });
}
for (const duration of [299, 300, 301, 180_000, 180_001]) {
  const trace = Array.from({ length: 20 }, (_, i) => ({ t: Math.round((i * duration) / 19), x: i * 0.3 + (i % 3), y: (i * 5) % 7 + i * 0.2 }));
  addTrace({ type: 'rotate', input: 'pointer', trace });
  addTrace({ type: 'rotate', input: 'keyboard', trace: trace.slice(0, 6), angle: 0 });
}
// pure random fuzz of a drag
for (let n = 0; n < 150; n += 1) {
  const count = int(2, 30);
  let t = 0;
  const trace = Array.from({ length: count }, () => {
    t += pick([0, 0, 1, 5, 16, 17, 40, 200, 500]);
    return { t, x: Math.round(between(-20, 400) * 10) / 10, y: Math.round(between(-20, 300) * 10) / 10 };
  });
  addTrace(slider(trace, { x: int(0, 300), y: int(0, 200) }));
  addTrace({ type: pick(['rotate', 'ring', 'scale']), input: 'pointer', trace });
}

// ---- 3. keyboard: slider, rotate, ring, scale ----
for (let n = 0; n < 40; n += 1) {
  const xs = Array.from({ length: int(2, 14) }, (_, i) => 20 + i * between(1, 20));
  const angle = between(-400, 400);
  addTrace({ type: pick(['rotate', 'ring']), input: 'keyboard', trace: keysTrace(xs), angle });
  addTrace({ type: pick(['rotate', 'ring']), input: 'keyboard', trace: keysTrace(xs), angle: xs[xs.length - 1] + pick([0, 0.4, 0.5, 0.6, 360, -360, 720]) });
  addTrace({ type: 'rotate', input: 'keyboard', trace: keysTrace(xs) });
  const scaleXs = xs.map((x) => 100 - (x % 60));
  addTrace({ type: 'scale', input: 'keyboard', trace: keysTrace(scaleXs), scale: scaleXs[scaleXs.length - 1] / 100 + pick([0, 0.005, 0.01, 0.011, 0.3]) });
  addTrace({ type: 'slider', input: 'keyboard', trace: keysTrace(xs, 130, 200, 50), x: xs[xs.length - 1] + pick([0, 2, 3, 3.01, 8]), y: 50 });
}
for (const [xs, angle] of [
  [[350, 355, 359.8], 0.2],
  [[20, 35, 50, 65, 80, 95, 110, 120.4], 120.4],
  [[20, 35, 50, 65, 80, 95, 110, 120.4], 300],
  [[0, 15.5, 31], 31],
  [[0, 15.6, 31.2], 31.2],
  [[0, 15.5, 31, 46.5, 62, 77.5, 93, 108.5, 124, 139.5, 155, 170.5, 186, 201.5, 217], 217],
  [[0, 100, 200], 200],
  [[359, 1], 1],
]) {
  addTrace({ type: 'rotate', input: 'keyboard', trace: keysTrace(xs, 200), angle });
  addTrace({ type: 'ring', input: 'keyboard', trace: keysTrace(xs, 200), angle });
}
addTrace({ type: 'slider', input: 'keyboard', trace: keysTrace([1, 2]), x: 2, y: 0 });
addTrace({ type: 'slider', input: 'keyboard', trace: keysTrace([1, 2, 3].map((x) => x), 1), x: 3, y: 0 });
addTrace({ type: 'slider', input: 'keyboard', trace: [{ t: 0, x: 1, y: 1 }, { t: 400, x: 2, y: 1 }, { t: 400, x: 3, y: 1 }], x: 3, y: 1 });
addTrace({ type: 'slider', input: 'keyboard', trace: [] });

// ---- 4. icons, odd, link types ----
const points = [{ x: 60, y: 90 }, { x: 200, y: 120 }, { x: 130, y: 170 }, { x: 10, y: 10 }];
for (let n = 0; n < 40; n += 1) {
  const count = int(1, 4);
  const taps = points.slice(0, count);
  const trace = humanTaps(taps, n + 1);
  addTrace({ type: 'icons', input: 'pointer', trace, taps });
  addTrace({ type: 'icons', input: 'pointer', trace, taps: taps.map((p) => ({ x: p.x + between(-4, 4), y: p.y + between(-4, 4) })) });
  addTrace({ type: 'icons', input: 'pointer', trace: trace.map((s, i) => ({ ...s, t: 1000 + i * pick([100, 119, 120, 121, 500]) })), taps });
  addTrace({ type: 'icons', input: 'pointer', trace: trace.map((s, i) => ({ ...s, t: i * 400 })), taps });
  addTrace({ type: 'icons', input: 'pointer', trace: trace.map((s, i) => ({ ...s, t: i * pick([0, 1, 233, 350]) + 5 })), taps });
}
for (const span of [699, 700, 701, 180_000, 180_001]) {
  addTrace({ type: 'icons', input: 'pointer', trace: [{ t: 0, x: 1, y: 1 }, { t: span / 2 | 0, x: 2, y: 2 }, { t: span, x: 3, y: 3 }], taps: [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }] });
}
addTrace({ type: 'icons', input: 'pointer', trace: [], taps: [] });
addTrace({ type: 'icons', input: 'pointer', trace: [{ t: 1, x: 1, y: 1 }] });
for (let n = 0; n < 30; n += 1) {
  const tap = { x: int(0, 300), y: int(0, 200) };
  const d = pick([0, 2, 3, 3.0001, 4]);
  addTrace({ type: 'odd', input: 'pointer', taps: [tap], trace: [{ t: int(0, 2000), x: tap.x + d, y: tap.y }] });
}
addTrace({ type: 'odd', input: 'pointer', taps: [{ x: 1, y: 1 }, { x: 2, y: 2 }], trace: [{ t: 5, x: 1, y: 1 }] });
addTrace({ type: 'odd', input: 'pointer', taps: [], trace: [] });
addTrace({ type: 'odd', input: 'pointer', trace: [{ t: 5, x: 1, y: 1 }] });

const from = { x: 62, y: 72 };
const to = { x: 278, y: 178 };
const linkTypes = ['swap', 'pair', 'shadow', 'gobang', 'keypath'];
for (let n = 0; n < 60; n += 1) {
  const type = linkTypes[n % 5];
  const trace = humanDrag(from.x, to.x, { seed: n + 1, fromY: from.y, toY: to.y, durationMs: 400 + n * 20 });
  const taps = [trace[0], trace[trace.length - 1]].map(({ x, y }) => ({ x, y }));
  addTrace({ type, input: 'pointer', trace, taps });
  addTrace({ type, input: 'touch', trace, taps: [{ x: taps[0].x + pick([0, 3, 3.5]), y: taps[0].y }, taps[1]] });
  addTrace({ type, input: 'pointer', trace, taps: [taps[0], { x: taps[1].x, y: taps[1].y + pick([0, 2.9, 3, 3.1]) }] });
  addTrace({ type, input: 'pointer', trace, taps: [taps[1], taps[0]] });
  addTrace({ type, input: 'pointer', trace, taps: [taps[0]] });
  addTrace({ type, input: 'pointer', trace: trace.slice(0, int(1, 7)), taps });
  const script = linearScript(from.x, to.x).map((s, i) => ({ ...s, y: from.y + i * 5 + (i % 3) }));
  addTrace({ type, input: 'pointer', trace: script, taps: [script[0], script[script.length - 1]] });
  const two = [{ t: 0, ...from }, { t: pick([0, 100, 249, 250, 251, 900, 180_000, 180_001]), ...to }];
  addTrace({ type, input: 'pointer', trace: two, taps: [from, to] });
  addTrace({ type, input: 'pointer', trace: two, taps: [to, from] });
  const keys = [20, 60, 100, 140, 180].map((x, i) => ({ t: 200 + i * 130, x, y: 50 + i * 20 }));
  addTrace({ type, input: 'keyboard', trace: keys, taps: [keys[1], pick([keys[4], { x: 0, y: 0 }, { x: 182.9, y: 130 }, { x: 183.1, y: 130 }])] });
  addTrace({ type, input: 'keyboard', trace: keys.map((p) => ({ ...p, t: 5 })), taps: [keys[1], keys[4]] });
  addTrace({ type, input: 'keyboard', trace: [], taps: [keys[1], keys[4]] });
  addTrace({ type, input: 'pointer', trace: [], taps: [from, to] });
}

// ---- 5. checkbox ----
for (let n = 0; n < 50; n += 1) {
  const approach = humanDrag(5, 22, { seed: n + 1, fromY: 3, toY: 14, durationMs: 100 + n * 15 });
  const last = approach[approach.length - 1];
  const click = { x: last.x + pick([0, 5.9, 6, 6.1, 20]), y: last.y };
  addTrace({ type: 'checkbox', input: 'pointer', trace: approach, click, elapsedMs: pick([undefined, 5000, 100, last.t - 50, last.t + 50, last.t + 49.9, last.t + 51]) });
  addTrace({ type: 'checkbox', input: 'pointer', trace: approach.slice(0, int(1, 9)), click });
  addTrace({ type: 'checkbox', input: 'pointer', trace: approach });
  addTrace({ type: 'checkbox', input: 'pointer', trace: undefined, click });
  addTrace({ type: 'checkbox', input: 'keyboard', trace: undefined });
  addTrace({ type: 'checkbox', input: 'touch', trace: approach.slice(0, 2) });
  addTrace({ type: 'checkbox', input: 'pointer', trace: approach.map((s, i) => ({ ...s, t: i * 16 })), click: { x: last.x, y: last.y } });
}

// ---- 6. limit overrides ----
const overrideSets = [
  { minDragSamples: 3 }, { minDragSamples: 0 }, { minKeySamples: 0 }, { minDragDurationMs: 0 }, { maxDurationMs: 500 },
  { maxSpeed: 0.5 }, { maxSpeed: 100 }, { minSpeedVariation: 0 }, { minSpeedVariation: 5 }, { minLateralDeviation: 0 },
  { minLateralDeviation: 50 }, { minPathLength: 0 }, { minPathLength: 1e6 }, { maxZeroDtRatio: 1 }, { maxZeroDtRatio: 0 },
  { maxZeroDtJump: 0 }, { tapMatchDistance: 0 }, { tapMatchDistance: 50 }, { minTapGapMs: 0 }, { minTapSpanMs: 0 },
  { minLinkTapGapMs: 0 }, { linkEndDistance: 0 }, { linkEndDistance: 100 }, { minCheckboxSamples: 2 }, { minCheckboxSamples: 0 },
  { minCheckboxDurationMs: 0 }, { checkboxEndDistance: 0 }, { checkboxEndDistance: 100 },
];
const sampleInputs = [
  slider(baseDrag(1)),
  slider(baseDrag(2).map((s, i) => ({ ...s, t: i * 16 }))),
  slider(linearScript(30, 215).map((s, i) => ({ ...s, y: 230 - i * 6.75 + (i % 3) })), { x: 180, y: 60 }),
  { type: 'rotate', input: 'pointer', trace: baseDrag(3) },
  { type: 'icons', input: 'pointer', trace: humanTaps(points.slice(0, 3)), taps: points.slice(0, 3) },
  { type: 'swap', input: 'pointer', trace: [{ t: 0, ...from }, { t: 300, ...to }], taps: [from, to] },
  { type: 'swap', input: 'pointer', trace: humanDrag(from.x, to.x, { fromY: from.y, toY: to.y }), taps: [from, to] },
  { type: 'slider', input: 'keyboard', trace: keysTrace([20, 60, 100], 130, 200, 50), x: 100, y: 50 },
  { type: 'checkbox', input: 'pointer', trace: humanDrag(5, 22, { seed: 2, fromY: 3, toY: 14, durationMs: 200 }), click: { x: 22, y: 14 } },
  { type: 'checkbox', input: 'pointer', trace: humanDrag(5, 22, { seed: 2, fromY: 3, toY: 14, durationMs: 200 }).slice(0, 5), click: { x: 22, y: 14 } },
  { type: 'rotate', input: 'pointer', trace: [{ t: 0, x: 1, y: 1 }, { t: 400, x: 50, y: 50 }, { t: 800, x: 90, y: 20 }] },
  { type: 'rotate', input: 'pointer', trace: [{ t: 0, x: 1, y: 1 }] },
  { type: 'rotate', input: 'keyboard', trace: [] },
];
for (const limits of overrideSets) for (const input of sampleInputs) addTrace(input, limits);

// ---- 7. answer check ----
const addAnswer = (answer, solution) => {
  const result = isPuzzleAnswerCorrect(answer, { id: 'xxxxxxxx', powNumber: 0, ...solution });
  cases.push({ kind: 'answer', answer, solution: enc(solution), expected: result });
};
const around = [-31, -30, -3, -1, -0.0001, 0, 0.0001, 1, 3, 17, 18, 19, 27, 30, 360, -360, 720, 180];
const sliderAns = { kind: 'slider', x: 190.5, y: 60, size: 70, start: { x: 6, y: 206 }, tolerance: 6 };
for (const dx of around) for (const dy of [0, 6, -6, 4.2426, 4.2427, 7, 100]) addAnswer(sliderAns, { x: sliderAns.x + dx / 10, y: sliderAns.y + dy });
for (const bad of [Number.NaN, Infinity, -Infinity, 1e308]) {
  addAnswer(sliderAns, { x: bad, y: 60 });
  addAnswer(sliderAns, { x: 190.5, y: bad });
}
addAnswer(sliderAns, { x: 190.5 });
addAnswer(sliderAns, {});
for (const kind of ['rotate', 'ring']) {
  for (const shown of [42, 100.5, 180, 270, 359.9, 0, -30, 400]) {
    const ans = { kind, shownAngle: shown, tolerance: 8 };
    for (const d of around) addAnswer(ans, { angle: 360 - shown + d });
    for (const d of [7.9999, 8, 8.0001, -8, -8.0001]) addAnswer(ans, { angle: -shown + d });
    addAnswer(ans, { angle: Number.NaN });
    addAnswer(ans, { angle: Infinity });
    addAnswer(ans, {});
    addAnswer(ans, { angle: 1e17 });
    addAnswer(ans, { angle: -1e17 });
  }
}
const grid = { columns: 4, rows: 3, tileWidth: 70, tileHeight: 66.5 };
const tileOf = (c, r) => ({ x: c * 70 + 10, y: r * 66.5 + 10 });
const swapAns = { kind: 'swap', ...grid, a: { col: 1, row: 0 }, b: { col: 3, row: 2 } };
const gobangAns = { kind: 'gobang', ...grid, from: { col: 1, row: 0 }, to: { col: 3, row: 2 } };
for (const ans of [swapAns, gobangAns]) {
  const a = tileOf(1, 0);
  const b = tileOf(3, 2);
  addAnswer(ans, { taps: [a, b] });
  addAnswer(ans, { taps: [b, a] });
  addAnswer(ans, { taps: [a, a] });
  addAnswer(ans, { taps: [a] });
  addAnswer(ans, { taps: [a, b, b] });
  addAnswer(ans, { taps: [] });
  addAnswer(ans, {});
  addAnswer(ans, { taps: [a, { x: -5, y: 10 }] });
  addAnswer(ans, { taps: [a, { x: -0.0001, y: 10 }] });
  addAnswer(ans, { taps: [a, { x: 280, y: 10 }] });
  addAnswer(ans, { taps: [a, { x: 279.9999, y: 199.9 }] });
  addAnswer(ans, { taps: [a, { x: 279.9999, y: 199.5 }] });
  addAnswer(ans, { taps: [a, { x: 9999, y: 10 }] });
  addAnswer(ans, { taps: [{ x: 70, y: 0 }, { x: 279, y: 133 }] });
  addAnswer(ans, { taps: [{ x: 69.9999, y: 0 }, { x: 279, y: 133 }] });
  addAnswer(ans, { taps: [{ x: Number.NaN, y: 0 }, b] });
  addAnswer(ans, { taps: [{ x: Infinity, y: 0 }, b] });
  addAnswer(ans, { taps: [a, { x: 100, y: -Infinity }] });
  for (let n = 0; n < 40; n += 1) addAnswer(ans, { taps: [{ x: between(-10, 290), y: between(-10, 210) }, { x: between(-10, 290), y: between(-10, 210) }] });
}
addAnswer({ ...swapAns, tileWidth: 0 }, { taps: [{ x: 1, y: 1 }, { x: 2, y: 2 }] });
addAnswer({ ...swapAns, tileWidth: 0 }, { taps: [{ x: 0, y: 1 }, { x: 0, y: 2 }] });
addAnswer({ ...gobangAns, tileHeight: 0 }, { taps: [{ x: 1, y: 0 }, { x: 2, y: 0 }] });
const pairAns = { kind: 'pair', targets: [{ x: 60, y: 90 }, { x: 200, y: 120 }], tolerance: 18 };
for (const d of [0, 17, 17.9999, 18, 18.0001, 19, 100]) {
  addAnswer(pairAns, { taps: [{ x: 60 + d, y: 90 }, { x: 200, y: 120 }] });
  addAnswer(pairAns, { taps: [{ x: 200, y: 120 - d }, { x: 60, y: 90 }] });
  addAnswer(pairAns, { taps: [{ x: 60 + d * 0.6, y: 90 + d * 0.8 }, { x: 200, y: 120 }] });
}
addAnswer(pairAns, { taps: [{ x: 60, y: 90 }, { x: 60, y: 90 }] });
addAnswer(pairAns, { taps: [{ x: 60, y: 90 }] });
addAnswer(pairAns, {});
for (const kind of ['shadow', 'keypath']) {
  const ans = { kind, from: { x: 50, y: 60 }, to: { x: 250, y: 160 }, fromTolerance: 18, toTolerance: 26 };
  for (const d of [0, 17.99, 18, 18.01, 25, 26, 26.01]) {
    addAnswer(ans, { taps: [{ x: 50 + d, y: 60 }, { x: 250, y: 160 }] });
    addAnswer(ans, { taps: [{ x: 50, y: 60 }, { x: 250, y: 160 + d }] });
    addAnswer(ans, { taps: [{ x: 50 + d * 0.6, y: 60 + d * 0.8 }, { x: 250 - d * 0.8, y: 160 - d * 0.6 }] });
  }
  addAnswer(ans, { taps: [{ x: 250, y: 160 }, { x: 50, y: 60 }] });
  addAnswer(ans, { taps: [{ x: 50, y: 60 }, { x: 250, y: 160 }, { x: 250, y: 160 }] });
  addAnswer(ans, { taps: [{ x: Number.NaN, y: 60 }, { x: 250, y: 160 }] });
}
const iconsAns = { kind: 'icons', targets: [{ x: 50, y: 60 }, { x: 150, y: 90 }, { x: 250, y: 160 }], tolerance: 20 };
for (const d of [0, 19.9, 20, 20.1]) {
  addAnswer(iconsAns, { taps: iconsAns.targets.map((t, i) => ({ x: t.x + (i === 1 ? d : 0), y: t.y })) });
}
addAnswer(iconsAns, { taps: [...iconsAns.targets].reverse() });
addAnswer(iconsAns, { taps: iconsAns.targets.slice(0, 2) });
addAnswer(iconsAns, { taps: [...iconsAns.targets, iconsAns.targets[0]] });
addAnswer(iconsAns, { taps: [] });
addAnswer(iconsAns, {});
addAnswer(iconsAns, { taps: iconsAns.targets.map((t) => ({ x: t.x, y: Number.NaN })) });
const oddAns = { kind: 'odd', target: { x: 100, y: 100 }, tolerance: 22 };
for (const d of [0, 21.9, 22, 22.1, 1000]) addAnswer(oddAns, { taps: [{ x: 100 + d, y: 100 }] });
addAnswer(oddAns, { taps: [] });
addAnswer(oddAns, { taps: [{ x: 100, y: 100 }, { x: 100, y: 100 }] });
addAnswer(oddAns, {});
const scaleAns = { kind: 'scale', targetScale: 1.35, tolerance: 0.06 };
for (const v of [1.35, 1.29, 1.41, 1.2900001, 1.4100001, 0, -1.35, Number.NaN, Infinity, 1e308]) addAnswer(scaleAns, { scale: v });
addAnswer(scaleAns, {});
const accAns = { kind: 'accessible', expected: '17' };
for (const text of ['17', ' 17 ', '۱۷', '١٧', '1۷', '17.', '٣', 'seventeen', '', '\u3000۱۷\ufeff']) addAnswer(accAns, { text });
addAnswer(accAns, {});
addAnswer({ kind: 'accessible', expected: 'apple' }, { text: ' APPLE\n' });
addAnswer({ kind: 'accessible', expected: 'apple' }, { text: 'Apple' });
addAnswer({ kind: 'accessible', expected: 'کی' }, { text: 'كي' });

// ---- 8. angleDistance ----
for (const [a, b] of [[0, 0], [359.8, 0.2], [0.2, 359.8], [180, 0], [-90, 90], [720.5, -0.5], [1e17, 3], [Number.NaN, 1], [Infinity, 1], [-370, 10], [5.5, 5.5]]) {
  cases.push({ kind: 'angle', a: enc(a), b: enc(b), expected: enc(angleDistance(a, b)) });
}
for (let n = 0; n < 60; n += 1) {
  const a = between(-1000, 1000);
  const b = between(-1000, 1000);
  cases.push({ kind: 'angle', a, b, expected: angleDistance(a, b) });
}

// ---- 9. accessible normalisation ----
const normStrings = [
  '', ' ', '  hello  ', 'Hello   World', '\t\n a \u00a0\u2003b\u3000', '\ufeffx\ufeff', 'ABC', 'ÀÉ', 'İ', 'K', '۰۱۲۳۴۵۶۷۸۹', '٠١٢٣٤٥٦٧٨٩',
  'كيك', 'ي', 'ك', 'کی', 'a۱b٢c3', '۱ ۲', 'The Quick', 'Ünï', '\u0085x', '\u180ex', '\u200bx', '\u2028x\u2029', 'a\u0000b', '😀 x',
  'ΣΑΣ', 'ǅ', 'ﬁ', '1٫5', '۱۲۳٫۴', 'Apple, River',
];
for (const raw of normStrings) cases.push({ kind: 'normalize', raw, expected: normalizeAccessibleAnswer(raw) });

const out = resolve(here, '../tests/Fixtures/trace-answer-vectors.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ generatedBy: 'tools/vectors-trace.mjs', limits: TRACE_LIMITS, cases }, null, 0) + '\n');
const tally = {};
for (const c of cases) tally[c.kind] = (tally[c.kind] ?? 0) + 1;
const findings = {};
for (const c of cases) if (c.kind === 'trace') findings[String(c.expected)] = (findings[String(c.expected)] ?? 0) + 1;
console.log(JSON.stringify({ total: cases.length, tally, findings }));
