// Writes one PNG per puzzle type: node packages/kelid/scripts/samples.mjs <outDir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createKelid, KELID_TYPES, memoryStore } from '../dist/index.js';

const out = process.argv[2] ?? 'samples';
mkdirSync(out, { recursive: true });
const kelid = createKelid({
  secret: 'sample-secret-0123456789',
  store: memoryStore(),
  locale: process.argv[3] === 'fa' ? 'fa' : 'en',
});
const decode = (url) => Buffer.from(url.split(',')[1], 'base64');
for (const type of KELID_TYPES) {
  const challenge = await kelid.challenge({ action: 'sample', type });
  writeFileSync(join(out, `${type}.png`), decode(challenge.image));
  if (challenge.piece) writeFileSync(join(out, `${type}-piece.png`), decode(challenge.piece));
}
console.log(`wrote samples to ${out}`);
