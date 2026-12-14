// Usage: node tools/puzzle-dump.mjs <type> <seed> [default|derived] [locale] [--png out.png]
// Prints {answer, width, height, image sha256, piece sha256, ...} of one seeded puzzle.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import * as puzzle from '../../kelid/dist/puzzle/index.js';
import { SeededRng } from './lib/seeded-rng.mjs';

const GEN = {
  slider: puzzle.generateSlider, rotate: puzzle.generateRotate, swap: puzzle.generateSwap,
  pair: puzzle.generatePair, shadow: puzzle.generateShadow, ring: puzzle.generateRing,
  gobang: puzzle.generateGobang, odd: puzzle.generateOdd, scale: puzzle.generateScale,
  keypath: puzzle.generateKeypath, icons: (rng, locale) => puzzle.generateIcons(rng, locale),
};
const args = process.argv.slice(2);
const pngAt = args.indexOf('--png');
const png = pngAt >= 0 ? args.splice(pngAt, 2)[1] : undefined;
const [type, seed, styleName = 'default', locale = 'en'] = args;
const style = styleName === 'derived' ? puzzle.deriveStyle('fixed-test-style-secret-0123456789') : puzzle.DEFAULT_STYLE;
const out = GEN[type](new SeededRng(Number(seed), style), locale);
const sha = (b) => (b ? createHash('sha256').update(b).digest('hex') : undefined);
if (png) writeFileSync(png, out.image);
console.log(JSON.stringify({ ...out, image: sha(out.image), piece: sha(out.piece) }, null, 1));
