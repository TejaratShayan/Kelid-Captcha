// Measures puzzle generation time per type: node packages/kelid/scripts/bench.mjs [runs]
import { createKelid, KELID_TYPES, memoryStore } from '../dist/index.js';

const runs = Number(process.argv[2] ?? 100);
const kelid = createKelid({ secret: 'bench-secret-0123456789', store: memoryStore() });
const rows = [];
for (const type of KELID_TYPES) {
  await kelid.challenge({ action: 'bench', type }); // warm up
  const times = [];
  let bytes = 0;
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    const challenge = await kelid.challenge({ action: 'bench', type });
    times.push(performance.now() - start);
    bytes += challenge.image.length + (challenge.piece?.length ?? 0);
  }
  times.sort((a, b) => a - b);
  rows.push({
    type,
    'median ms': +times[Math.floor(runs / 2)].toFixed(1),
    'p95 ms': +times[Math.floor(runs * 0.95)].toFixed(1),
    'payload KB': +(bytes / runs / 1024).toFixed(1),
  });
}
console.table(rows);
console.log(`node ${process.version}, ${runs} runs per type, ${process.platform}/${process.arch}`);
