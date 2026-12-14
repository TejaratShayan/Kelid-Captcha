// Golden vectors for the puzzle drawing code: the REAL Node library (packages/kelid/dist) renders
// seeded puzzles of all 11 types (default and derived styles, many seeds) and records everything
// the PHP port must reproduce exactly: the public fields, the answer (as the JSON the server
// signs), the PNG structure (IHDR/PLTE hashes) and the SHA-256 of the INFLATED IDAT stream of the
// image and the piece (the zlib byte stream itself is implementation specific and not compared).
// Also: a few small complete PNGs (compared through decoded pixels), seeded Rng streams, derived
// styles, mask/glyph hashes of every glyph and piece kind, proof of work, accessible-answer
// normalization and the JavaScript number semantics Num must reproduce.
//
//   node packages/kelid-php/tools/vectors-puzzles.mjs [outDir]
//
// Writes <outDir>/puzzle-vectors.json and <outDir>/png/*.png (default: ../tests/Fixtures). Needs
// `npm run build -w @tejaratshayan/kelid` first. Output is deterministic: no timestamps, stable key
// order, fixed seeds. The `slow` section holds many more seeds (PHPUnit group "slow").
import { createHash, createHmac } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectPng } from './lib/png-inspect.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '../../kelid/dist');
const puzzle = await import(`file://${dist}/puzzle/index.js`);
const { powDigest } = await import(`file://${dist}/pow.js`);
const { normalizeAccessibleAnswer } = await import(`file://${dist}/puzzle/accessible.js`);
const { SeededRng, mulberry32 } = await import('./lib/seeded-rng.mjs');

const outDir = resolve(process.argv[2] ?? resolve(here, '../tests/Fixtures'));

const TYPES = ['slider', 'rotate', 'swap', 'pair', 'shadow', 'ring', 'gobang', 'odd', 'scale', 'keypath', 'icons'];
const GEN = {
  slider: puzzle.generateSlider, rotate: puzzle.generateRotate, swap: puzzle.generateSwap,
  pair: puzzle.generatePair, shadow: puzzle.generateShadow, ring: puzzle.generateRing,
  gobang: puzzle.generateGobang, odd: puzzle.generateOdd, scale: puzzle.generateScale,
  keypath: puzzle.generateKeypath, icons: (rng, locale) => puzzle.generateIcons(rng, locale),
};
/** Style secrets of the derived-style vectors (index 0 is the secret of tools/puzzle-dump.mjs). */
const STYLE_SECRETS = [
  'fixed-test-style-secret-0123456789', 'another-installation-secret-abcdef', 'kelid-style-3', 'k3y/ünïcode secret ✓',
  '0000000000000000', 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz',
];
const styleOf = (index) => (index < 0 ? puzzle.DEFAULT_STYLE : puzzle.deriveStyle(STYLE_SECRETS[index]));
const styles = STYLE_SECRETS.map((_, index) => styleOf(index));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

// ------------------------------------------------------------------ coverage instrumentation
const familyHits = {};
for (const family of puzzle.SCENE_FAMILIES ?? Object.keys(puzzle.PAINTERS)) {
  const original = puzzle.PAINTERS[family];
  puzzle.PAINTERS[family] = (...args) => {
    familyHits[family] = (familyHits[family] ?? 0) + 1;
    return original(...args);
  };
}
const rotateHits = {};
puzzle.UPRIGHT_SCENES.forEach((scene, index) => {
  puzzle.UPRIGHT_SCENES[index] = (...args) => {
    rotateHits[index] = (rotateHits[index] ?? 0) + 1;
    return scene(...args);
  };
});

// ------------------------------------------------------------------ puzzle vectors
function pngReport(png) {
  const { width, height, ...structure } = inspectPng(png);
  return { width, height, ...structure };
}

function vector(type, seed, styleIndex, locale) {
  const before = { ...familyHits };
  const rotatesBefore = { ...rotateHits };
  const made = GEN[type](new SeededRng(seed, styleOf(styleIndex)), locale);
  const families = Object.keys(familyHits).filter((family) => familyHits[family] !== (before[family] ?? 0));
  const rotates = Object.keys(rotateHits).filter((index) => rotateHits[index] !== (rotatesBefore[index] ?? 0));
  const entry = { type, seed, style: styleIndex, locale: type === 'icons' ? locale : null };
  entry.public = {
    type: made.type, width: made.width, height: made.height,
    ...(made.pieceWidth !== undefined && { pieceWidth: made.pieceWidth }),
    ...(made.pieceHeight !== undefined && { pieceHeight: made.pieceHeight }),
    ...(made.count !== undefined && { count: made.count }),
    ...(made.columns !== undefined && { columns: made.columns }),
    ...(made.rows !== undefined && { rows: made.rows }),
    ...(made.decoys !== undefined && { decoys: made.decoys }),
  };
  entry.answerJson = JSON.stringify(made.answer);
  entry.image = pngReport(made.image);
  entry.piece = made.piece === undefined ? null : pngReport(made.piece);
  entry.families = families;
  entry.rotateScenes = rotates;
  return { entry, made };
}

/** Plan: a fixed core grid, then seeds added until every scene family and rotate scene is covered. */
const plan = [];
for (const type of TYPES) {
  for (let seed = 1; seed <= 5; seed += 1) {
    plan.push([type, seed, -1, 'en']);
    plan.push([type, seed, (seed + type.length) % STYLE_SECRETS.length, seed % 2 === 0 ? 'fa' : 'en']);
  }
}
for (const seed of [6, 7]) {
  plan.push(['icons', seed, -1, 'fa']);
  plan.push(['icons', seed, 0, 'en']);
}

const vectors = [];
const fullPngs = [];
const covered = { families: new Set(), rotate: new Set() };
const PNG_PICKS = new Map([['rotate:1:-1', 'image'], ['ring:2:-1', 'piece'], ['slider:3:-1', 'piece'], ['scale:1:-1', 'piece']]);
const PNG_LIMIT = 60_000;
function record(spec, bucket) {
  const [type, seed, styleIndex, locale] = spec;
  const { entry, made } = vector(type, seed, styleIndex, locale);
  entry.families.forEach((family) => covered.families.add(family));
  entry.rotateScenes.forEach((index) => covered.rotate.add(index));
  bucket.push(entry);
  return { entry, made };
}
for (const spec of plan) {
  const { entry, made } = record(spec, vectors);
  const pick = PNG_PICKS.get(`${spec[0]}:${spec[1]}:${spec[2]}`);
  if (pick !== undefined) {
    const png = pick === 'piece' ? made.piece : made.image;
    entry.fullPng = `png/${spec[0]}-${spec[1]}-${pick}.png`;
    fullPngs.push([entry.fullPng, png]);
  }
}
// Small whole-picture samples of two more types (smallest sizes): swap and gobang tiles.
for (const [type, seed] of [['gobang', 4], ['swap', 5]]) {
  const entry = vectors.find((candidate) => candidate.type === type && candidate.seed === seed && candidate.style < 0);
  const made = GEN[type](new SeededRng(seed, puzzle.DEFAULT_STYLE), 'en');
  entry.fullPng = `png/${type}-${seed}-image.png`;
  fullPngs.push([entry.fullPng, made.image]);
}
// Top up until all 18 families and all 8 rotate scenes appeared (deterministic search order).
const ALL_FAMILIES = puzzle.SCENE_FAMILIES ?? Object.keys(puzzle.PAINTERS);
for (let seed = 100; seed < 2000; seed += 1) {
  const missingFamilies = ALL_FAMILIES.filter((family) => !covered.families.has(family));
  const missingRotate = puzzle.UPRIGHT_SCENES.map((_, index) => String(index)).filter((index) => !covered.rotate.has(index));
  if (missingFamilies.length === 0 && missingRotate.length === 0) break;
  const type = missingRotate.length > 0 ? 'rotate' : TYPES[seed % TYPES.length];
  const styleIndex = seed % 3 === 0 ? -1 : seed % STYLE_SECRETS.length;
  const { entry } = record([type, seed, styleIndex, 'en'], vectors);
  if (!entry.families.some((family) => missingFamilies.includes(family)) && !entry.rotateScenes.some((index) => missingRotate.includes(index))) {
    vectors.pop();
  }
}

// "slow" group: many more seeds over every type, both style kinds.
const slow = [];
for (const type of TYPES) {
  for (let seed = 1000; seed < 1030; seed += 1) {
    record([type, seed, seed % 4 === 0 ? -1 : seed % STYLE_SECRETS.length, seed % 3 === 0 ? 'fa' : 'en'], slow);
  }
}

// ------------------------------------------------------------------ glyph and piece masks
const frameOf = (cx, cy, radius) => ({
  x0: Math.floor(cx - radius - 4), y0: Math.floor(cy - radius - 4),
  width: Math.ceil(radius * 2 + 8), height: Math.ceil(radius * 2 + 8),
});
const maskHash = (mask) => sha(Buffer.from(mask.data.buffer, mask.data.byteOffset, mask.data.byteLength));
const maskReport = (mask) => ({ x0: mask.x0, y0: mask.y0, width: mask.width, height: mask.height, sha: maskHash(mask) });
const glyphs = [];
puzzle.ICON_KINDS.forEach((kind, index) => {
  const variants = [
    { cx: 40, cy: 40, radius: 26, angle: 0, mirror: false },
    { cx: 40.5, cy: 39.25, radius: 22.5, angle: 0.7 + index * 0.31, mirror: true },
    { cx: 33.3, cy: 41.7, radius: 17, angle: -2.4 + index * 0.11, mirror: false },
  ];
  glyphs.push({
    kind,
    masks: variants.map((v) => ({ ...v, ...maskReport(puzzle.iconMask(kind, v.cx, v.cy, v.radius, v.angle, frameOf(v.cx, v.cy, v.radius), v.mirror)) })),
    drawn: [-1, 0, 1].map((styleIndex) => {
      const raster = new puzzle.Raster(88, 88);
      raster.fill([200, 210, 220]);
      puzzle.drawIcon(raster, { kind, color: [30 + index * 5, 120, 200 - index * 4] }, 44, 44, 28, 0.4 + index * 0.17, index % 2 === 1, styleOf(styleIndex));
      return { style: styleIndex, sha: sha(raster.data) };
    }),
  });
});
const pieces = [];
for (const kind of puzzle.PIECE_KINDS) {
  for (const seed of [1, 2, 3]) {
    const rng = new SeededRng(seed, puzzle.DEFAULT_STYLE);
    const size = 60 + seed * 7;
    const mask = puzzle.pieceMask(kind, 60.5, 58, size, { x0: 0, y0: 0, width: 128, height: 120 }, rng);
    pieces.push({ kind, seed, size, ...maskReport(mask), next: rng.float() });
  }
}

// ------------------------------------------------------------------ rng, styles, pow, accessible, num
const seededRng = [1, 2, 42, 0xdeadbeef, 123456789].map((seed) => {
  const rng = new SeededRng(seed, puzzle.DEFAULT_STYLE);
  const floats = Array.from({ length: 20 }, () => rng.float());
  const noise = new SeededRng(seed, puzzle.DEFAULT_STYLE).pixelNoise();
  const noiseFloats = Array.from({ length: 10 }, () => noise());
  const raw = mulberry32(seed);
  return { seed, floats, pixelNoise: noiseFloats, raw: Array.from({ length: 5 }, () => raw()) };
});

const derivedStyles = [
  ...STYLE_SECRETS, 'a', 'secret-b', 'x'.repeat(64), '5a1d4e8c0b7f3926d1e0a47b6c93f852', 'مخفی', '1234567890',
].map((secret) => ({ secret, style: puzzle.deriveStyle(secret), allowed: puzzle.allowedGlyphs(puzzle.deriveStyle(secret), puzzle.ICON_KINDS) }));
const styleSecrets = ['s', 'test-secret-of-sufficient-length-000', 'another secret', 'ü'.repeat(20)].map((secret) => ({
  secret, derived: puzzle.defaultStyleSecret(secret),
}));

const POW_SECRET = 'test-secret-of-sufficient-length-000';
const pow = {
  secret: POW_SECRET,
  samples: [
    ['', 0], ['salt', 1], ['abc', 9], ['abc', 10], ['4f9a2c6e1b', 12345], ['ünï', 99999], ['x'.repeat(40), 4999999], ['s', 50000000],
  ].map(([salt, number]) => {
    const challenge = powDigest(salt, number);
    return {
      salt, number, digest: challenge,
      signature: createHmac('sha256', Buffer.from(POW_SECRET)).update(`SHA-256.${salt}.${challenge}.${number + 100}`).digest('hex'),
      maxNumber: number + 100,
    };
  }),
};

const accessible = [
  '  Hello   World ', 'APPLE', '۱۲۳۴۵۶۷۸۹۰', '٠١٢٣٤٥٦٧٨٩', 'كيف حالك', 'ي ك ی ک', '', '   ', 'a\tb\nc', 'ÀÉÎÕÜ ÇĞİ', 'Ω Σ', 'tab nbsp', 'x۱y٢z3',
  'پنج ۵', 'ABC۱۲۳def', ' em space ', 'İstanbul', 'ǅ',
].map((raw) => ({ raw, normalized: normalizeAccessibleAnswer(raw) }));

const rngNum = mulberry32(2024);
const rand = (scale) => (rngNum() / 0x1_0000_0000 - 0.5) * scale;
const roundIns = [0, -0, 0.5, -0.5, 1.5, -1.5, 2.5, -2.5, 0.49999999999999994, -0.49999999999999994, 0.5000000000000001, 4503599627370495.5,
  -4503599627370495.5, 1e15 + 0.5, 254.5, 255.5, 0.1, -0.1, 0.9, -0.9, 7.499999999999999, -7.500000000000001];
const byteIns = [0, -0.0001, 0.5, 1.5, 2.5, 3.5, 254.5, 254.4999999, 254.5000001, 255, 255.0001, 256, 1e9, -1e9, 12.499999, 12.5, 12.500001, 100.5, 101.5];
const f32Ins = [0, 1, 0.1, 1 / 3, 16777217, 16777216.5, 1e-45, 3.5e38, 3.4028235e38, 3.4028236e38, 1e39, -1e39, 0.30000001192092896, 123456.789];
const int32Ins = [0, 1, -1, 2147483647, 2147483648, -2147483648, -2147483649, 4294967295, 4294967296, 4294967297, 1e10, -1e10, 12345.9, -12345.9, 2 ** 53, -(2 ** 53), 1e21, 3000000000.5];
for (let i = 0; i < 120; i += 1) {
  roundIns.push(rand(40), Math.floor(rand(40)) + 0.5);
  byteIns.push(rand(600) + 127, Math.floor(rand(256)) + 0.5);
  f32Ins.push(rand(1000), rand(1e-3), rand(1e8));
  int32Ins.push(Math.floor(rand(2 ** 34)), rand(2 ** 33));
}
const imulIns = [[0, 0], [1, -1], [2147483647, 2], [-2147483648, -1], [65536, 65536], [123456789, 987654321], [0x7fffffff, 0x7fffffff], [-5, 3]];
for (let i = 0; i < 80; i += 1) imulIns.push([(rngNum() | 0), (rngNum() | 0)]);
const num = {
  round: roundIns.map((x) => [x, Math.round(x)]),
  byte: byteIns.map((x) => [x, new Uint8ClampedArray([x])[0]]),
  f32: f32Ins.filter((x) => Number.isFinite(Math.fround(x))).map((x) => [x, Math.fround(x)]),
  int32: int32Ins.map((x) => [x, x | 0, x >>> 0]),
  imul: imulIns.map(([a, b]) => [a, b, Math.imul(a, b)]),
  mod: Array.from({ length: 60 }, () => { const a = rand(1000); const b = rand(50) || 1; return [a, b, a % b]; }),
  sign: [-3.5, 0, 2, -0.0001].map((x) => [x, Math.sign(x)]),
};

// ------------------------------------------------------------------ write
const coverage = {
  sceneFamilies: Object.fromEntries(ALL_FAMILIES.map((family) => [family, vectors.filter((v) => v.families.includes(family)).length])),
  rotateScenes: Object.fromEntries(puzzle.UPRIGHT_SCENES.map((_, index) => [String(index), vectors.filter((v) => v.rotateScenes.includes(String(index))).length])),
  rotateCountryside: vectors.filter((v) => v.type === 'rotate' && v.rotateScenes.length === 0).length,
  glyphKinds: glyphs.length,
  pieceKinds: [...new Set(pieces.map((p) => p.kind))],
  types: Object.fromEntries(TYPES.map((type) => [type, vectors.filter((v) => v.type === type).length])),
  iconLocales: [...new Set(vectors.filter((v) => v.type === 'icons').map((v) => v.locale))].sort(),
};
for (const family of ALL_FAMILIES) if (coverage.sceneFamilies[family] === 0) throw new Error(`scene family not covered: ${family}`);
for (const [index, count] of Object.entries(coverage.rotateScenes)) if (count === 0) throw new Error(`rotate scene not covered: ${index}`);
if (glyphs.length !== 40 || pieces.length < 4) throw new Error('glyph or piece coverage incomplete');

const line = (items) => `[\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]`;
const body = [
  `"generatedBy": "tools/vectors-puzzles.mjs"`,
  `"styleSecrets": ${JSON.stringify(STYLE_SECRETS)}`,
  `"coverage": ${JSON.stringify(coverage)}`,
  `"vectors": ${line(vectors)}`,
  `"slow": ${line(slow)}`,
  `"glyphs": ${line(glyphs)}`,
  `"pieces": ${line(pieces)}`,
  `"seededRng": ${line(seededRng)}`,
  `"defaultStyle": ${JSON.stringify(puzzle.DEFAULT_STYLE)}`,
  `"derivedStyles": ${line(derivedStyles)}`,
  `"styleSecretDerivation": ${JSON.stringify(styleSecrets)}`,
  `"pow": ${JSON.stringify(pow)}`,
  `"accessible": ${line(accessible)}`,
  `"num": ${JSON.stringify(num)}`,
];
mkdirSync(resolve(outDir, 'png'), { recursive: true });
writeFileSync(resolve(outDir, 'puzzle-vectors.json'), `{\n${body.join(',\n')}\n}\n`);
for (const [name, png] of fullPngs) writeFileSync(resolve(outDir, name), png);
console.log(JSON.stringify({ vectors: vectors.length, slow: slow.length, fullPngs: fullPngs.map(([name, png]) => [name, png.length]), coverage }));
