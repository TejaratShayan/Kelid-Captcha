// Verifies the challenges issued by the PHP library (tools/issue-php.php) with the REAL Node
// library and the same secret: Node must reach exactly the verdict, proof and observer events PHP
// reached. Exits 1 on the first disagreement.
//
//   node packages/kelid-php/tools/check-php-issued.mjs [file]      (default: tests/Fixtures/php-issued.json)
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '../../kelid/dist');
const { createKelid, memoryStore } = await import(`file://${dist}/index.js`);

const file = process.argv[2] ?? resolve(here, '../tests/Fixtures/php-issued.json');
const fixture = JSON.parse(readFileSync(file, 'utf8'));

let steps = 0;
const failures = [];

for (const c of fixture.cases) {
  let now = 0;
  const clock = () => now;
  const store = memoryStore({ clock });
  const events = [];
  const o = c.options;
  const kelid = createKelid({
    secret: fixture.secret,
    store,
    clock,
    ttlSeconds: o.ttlSeconds,
    minSolveMs: o.minSolveMs,
    accessible: o.accessible,
    pow: o.powDifficulty === false ? false : { difficulty: o.powDifficulty },
    ...(o.checkbox && { checkbox: { minElapsedMs: o.checkboxMinElapsedMs } }),
    trace: o.trace
      ? { detectReplay: o.detectTraceReplay, ...(o.minDragDurationMs !== null && { limits: { minDragDurationMs: o.minDragDurationMs } }) }
      : false,
    onEvent: (event) => events.push(event),
  });
  for (const issued of c.issued) {
    now = issued.atMs;
    if (!(await store.set(issued.key, issued.value, issued.ttlSeconds, { nx: true }))) {
      failures.push(`${c.name}: could not load ${issued.key}`);
    }
  }
  for (const [number, step] of c.steps.entries()) {
    now = step.atMs;
    events.length = 0;
    const verdict = await kelid.verify(step.solution, step.context);
    const p = verdict.ok ? verdict.proof : undefined;
    const got = {
      ok: verdict.ok,
      reason: verdict.ok ? null : verdict.reason,
      proof: p === undefined ? null : {
        action: p.action, level: p.level, type: p.type ?? null, bindTo: p.bindTo ?? null,
        verifiedAt: p.verifiedAt, accessible: p.accessible, input: p.input ?? null,
      },
      events: [...events],
    };
    steps += 1;
    if (!isDeepStrictEqual(got, step.expect)) {
      failures.push(`${c.name} / step ${number} (${step.note})\n  PHP : ${JSON.stringify(step.expect)}\n  Node: ${JSON.stringify(got)}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`${failures.length} disagreement(s) between PHP and Node:\n${failures.join('\n')}`);
  process.exit(1);
}
console.log(`ok: Node agrees with PHP on ${steps} verifications in ${fixture.cases.length} cases`);
