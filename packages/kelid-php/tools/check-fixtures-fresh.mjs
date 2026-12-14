// Fails (exit 1) when the committed golden vectors in tests/Fixtures are stale: every Node
// generator `tools/vectors-*.mjs` is run against the REAL Node library in a scratch copy of the
// package layout and its output is compared with tests/Fixtures (PNG files are compared through
// their chunks and inflated image data, because the zlib byte stream may differ between zlib
// builds). `tools/issue-php.php` (the PHP-made fixture) is NOT part of this check.
//
//   npm run build -w @tejaratshayan/kelid        # required first: the generators import packages/kelid/dist
//   node packages/kelid-php/tools/check-fixtures-fresh.mjs
//
// Generators are deterministic (no timestamps, stable key order), so any difference means the
// fixtures must be regenerated (run the listed generator) and reviewed.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectPng } from './lib/png-inspect.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(here, '..');
const nodePackage = resolve(packageDir, '../kelid');
/** Fixtures that are not produced by a Node generator. */
const NOT_GENERATED = new Set(['php-issued.json']);

if (!existsSync(join(nodePackage, 'dist', 'index.js'))) {
  console.error('packages/kelid/dist is missing: run `npm run build -w @tejaratshayan/kelid` first');
  process.exit(2);
}

// Scratch layout: <tmp>/kelid -> real Node package (junction/symlink), <tmp>/kelid-php/{tools,tests/Fixtures}.
const scratch = mkdtempSync(join(tmpdir(), 'kelid-fixtures-'));
mkdirSync(join(scratch, 'kelid-php', 'tests', 'Fixtures'), { recursive: true });
symlinkSync(nodePackage, join(scratch, 'kelid'), 'junction');
cpSync(here, join(scratch, 'kelid-php', 'tools'), { recursive: true });

const generators = readdirSync(here).filter((name) => /^vectors-.*\.mjs$/.test(name)).sort();
const failures = [];
try {
  for (const generator of generators) {
    const run = spawnSync(process.execPath, [join(scratch, 'kelid-php', 'tools', generator)], {
      cwd: join(scratch, 'kelid-php'), encoding: 'utf8', maxBuffer: 1 << 28,
    });
    if (run.status !== 0) failures.push(`${generator}: generator failed\n${run.stderr}`);
  }

  const fresh = join(scratch, 'kelid-php', 'tests', 'Fixtures');
  const committed = join(packageDir, 'tests', 'Fixtures');
  const files = (root) => (existsSync(root) ? readdirSync(root, { recursive: true }).filter((name) => statSync(join(root, name)).isFile()).map((name) => name.split('\\').join('/')).sort() : []);
  const freshFiles = files(fresh);
  for (const name of freshFiles) {
    const target = join(committed, name);
    if (!existsSync(target)) {
      failures.push(`${name}: missing from tests/Fixtures`);
    } else if (name.endsWith('.png')) {
      if (JSON.stringify(inspectPng(readFileSync(join(fresh, name)))) !== JSON.stringify(inspectPng(readFileSync(target)))) failures.push(`${name}: picture differs`);
    } else if (!readFileSync(join(fresh, name)).equals(readFileSync(target))) {
      failures.push(`${name}: content differs`);
    }
  }
  for (const name of files(committed)) {
    if (!freshFiles.includes(name) && !NOT_GENERATED.has(name)) failures.push(`${name}: in tests/Fixtures but produced by no generator (stale file?)`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`Stale golden vectors:\n- ${failures.join('\n- ')}\nRegenerate with: node tools/vectors-<name>.mjs (from packages/kelid-php), then review the diff.`);
  process.exit(1);
}
console.log(`fixtures fresh: ${generators.length} generators (${generators.join(', ')}) reproduce ${relative(packageDir, join(packageDir, 'tests/Fixtures'))} exactly`);
