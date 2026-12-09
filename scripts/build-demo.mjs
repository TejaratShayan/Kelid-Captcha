// Builds the static GitHub Pages playground into demo/dist/ using real Kelid puzzles and verifiers.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Rng } from '../packages/kelid/dist/puzzle/rng.js';
import { generateSlider } from '../packages/kelid/dist/puzzle/slider.js';
import { generateRotate } from '../packages/kelid/dist/puzzle/rotate.js';
import { generateIcons } from '../packages/kelid/dist/puzzle/icons.js';
import { generateSwap } from '../packages/kelid/dist/puzzle/swap.js';
import { generatePair } from '../packages/kelid/dist/puzzle/pair.js';
import { generateShadow } from '../packages/kelid/dist/puzzle/shadow.js';
import { generateRing } from '../packages/kelid/dist/puzzle/ring.js';
import { generateGobang } from '../packages/kelid/dist/puzzle/gobang.js';
import { generateOdd } from '../packages/kelid/dist/puzzle/odd.js';
import { generateScale } from '../packages/kelid/dist/puzzle/scale.js';
import { generateKeypath } from '../packages/kelid/dist/puzzle/keypath.js';
import { toDataUrl } from '../packages/kelid/dist/puzzle/png.js';
import { deriveStyle } from '../packages/kelid/dist/puzzle/style.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const outDir = join(root, 'demo', 'dist');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const style = deriveStyle('kelid-github-pages-playground-v1');
const PER_TYPE = 4;

const generators = [
  ['slider', 'en', (rng) => generateSlider(rng)],
  ['rotate', 'en', (rng) => generateRotate(rng)],
  ['icons', 'en', (rng) => generateIcons(rng, 'en')],
  ['icons', 'fa', (rng) => generateIcons(rng, 'fa')],
  ['swap', 'en', (rng) => generateSwap(rng)],
  ['pair', 'en', (rng) => generatePair(rng)],
  ['shadow', 'en', (rng) => generateShadow(rng)],
  ['ring', 'en', (rng) => generateRing(rng)],
  ['gobang', 'en', (rng) => generateGobang(rng)],
  ['odd', 'en', (rng) => generateOdd(rng)],
  ['scale', 'en', (rng) => generateScale(rng)],
  ['keypath', 'en', (rng) => generateKeypath(rng)],
];

const pool = [];
for (const [, locale, fn] of generators) {
  for (let i = 0; i < PER_TYPE; i += 1) {
    const puzzle = fn(new Rng(style));
    pool.push({
      type: puzzle.type,
      locale,
      image: toDataUrl(puzzle.image),
      ...(puzzle.piece !== undefined && { piece: toDataUrl(puzzle.piece) }),
      width: puzzle.width,
      height: puzzle.height,
      ...(puzzle.pieceWidth !== undefined && { pieceWidth: puzzle.pieceWidth }),
      ...(puzzle.pieceHeight !== undefined && { pieceHeight: puzzle.pieceHeight }),
      ...(puzzle.count !== undefined && { count: puzzle.count }),
      ...(puzzle.columns !== undefined && { columns: puzzle.columns }),
      ...(puzzle.rows !== undefined && { rows: puzzle.rows }),
      answer: puzzle.answer,
    });
  }
}

writeFileSync(join(outDir, 'puzzles.json'), JSON.stringify(pool));
copyFileSync(join(root, 'demo', 'src', 'index.html'), join(outDir, 'index.html'));
copyFileSync(
  join(root, 'packages', 'web', 'dist', 'kelid.all.min.js'),
  join(outDir, 'kelid.min.js'),
);
copyFileSync(join(root, 'docs', 'images', 'kelid-icon.png'), join(outDir, 'kelid-icon.png'));

await build({
  entryPoints: [join(root, 'demo', 'src', 'verifier.ts')],
  outfile: join(outDir, 'verifier.js'),
  bundle: true,
  format: 'esm',
  target: 'es2020',
  minify: true,
});

console.log(`Built demo/dist with ${pool.length} real puzzles`);
