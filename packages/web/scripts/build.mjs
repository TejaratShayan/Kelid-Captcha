// Builds @tejaratshayan/kelid-web: compiled ESM + types (dist/), and one minified single-file bundle
// (dist/kelid.min.js) for <script type="module">.
import { execFileSync } from 'node:child_process';
import { rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
rmSync(`${root}dist`, { recursive: true, force: true });
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
execFileSync(process.execPath, [tsc, '-p', 'tsconfig.build.json'], { cwd: root, stdio: 'inherit' });
await build({
  entryPoints: [`${root}src/index.ts`],
  outfile: `${root}dist/kelid.min.js`,
  bundle: true,
  format: 'esm',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
});
await build({
  entryPoints: [`${root}src/all.ts`],
  outfile: `${root}dist/kelid.all.min.js`,
  bundle: true,
  format: 'esm',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
});
const coreSize = statSync(`${root}dist/kelid.min.js`).size;
const allSize = statSync(`${root}dist/kelid.all.min.js`).size;
console.log(
  `dist/kelid.min.js ${(coreSize / 1024).toFixed(1)} KB | dist/kelid.all.min.js ${(allSize / 1024).toFixed(1)} KB`,
);
