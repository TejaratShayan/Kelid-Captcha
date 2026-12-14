// Usage: node tools/diff-json.mjs a.json b.json  (exit 1 and print the first differing paths)
import { readFileSync } from 'node:fs';
const norm = (v) => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, norm(x)])) : v);
const a = norm(JSON.parse(readFileSync(process.argv[2], 'utf8')));
const b = norm(JSON.parse(readFileSync(process.argv[3], 'utf8')));
const diffs = [];
const walk = (x, y, p) => {
  if (JSON.stringify(x) === JSON.stringify(y)) return;
  if (x && y && typeof x === 'object' && typeof y === 'object') {
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${p}.${k}`);
  } else diffs.push(`${p}: node=${JSON.stringify(x)} php=${JSON.stringify(y)}`);
};
walk(a, b, '$');
if (diffs.length) { console.log(diffs.slice(0, 20).join('\n')); process.exit(1); }
console.log('identical');
