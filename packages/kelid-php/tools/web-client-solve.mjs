// Headless proof with the REAL browser client code of @tejaratshayan/kelid-web: takes a challenge
// issued by the PHP server and the answer a person would give, runs the client's own parsing
// (`parseChallenge`), its proof-of-work search (`searchPow`, the hand-written SHA-256 of the
// widget) and its solution assembly (`createKelidClient().solve`), and prints the solution object
// the element would POST. PHP then verifies it (tests/Kelid/WebClientTest.php).
//
//   echo '{"challenge": {...}, "answer": {...}}' | node packages/kelid-php/tools/web-client-solve.mjs
//
// Needs the built web package (`npm run build -w @tejaratshayan/kelid-web`, output packages/web/dist).
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webDist = resolve(here, '../../web/dist');
if (!existsSync(resolve(webDist, 'client.js'))) {
  console.error(`The web package is not built: run "npm run build -w @tejaratshayan/kelid-web" (looked in ${webDist}).`);
  process.exit(2);
}
const { createKelidClient, parseChallenge, isPuzzle, isCheckbox, isAccessible } = await import(`file://${webDist}/client.js`);
const { searchPow } = await import(`file://${webDist}/pow.js`);

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));

// The challenge arrives the way the element receives it: as the body of the endpoint's response.
const client = createKelidClient({
  endpoint: 'https://example.invalid/kelid/challenge',
  action: input.action ?? 'login',
  level: input.challenge.level,
  fetch: async () => new Response(JSON.stringify(input.challenge), { status: 200, headers: { 'Content-Type': 'application/json' } }),
});
let challenge;
try {
  challenge = await client.challenge();
} catch (error) {
  // `collectSignals` needs a browser: fall back to the client's own parser on the same body.
  challenge = parseChallenge(JSON.parse(JSON.stringify(input.challenge)));
}

const solution = await client.solve(challenge, input.answer);
const kind = isCheckbox(challenge) ? 'checkbox' : isAccessible(challenge) ? 'accessible' : isPuzzle(challenge) ? 'puzzle' : 'pow';
// Cross-check: the client's search function itself finds a number that is in the range.
if (challenge.pow !== undefined) {
  const direct = searchPow(challenge.pow, 0, challenge.pow.maxNumber);
  if (direct !== solution.powNumber) {
    console.error(`searchPow ${direct} differs from the solved number ${solution.powNumber}`);
    process.exit(3);
  }
}
process.stdout.write(`${JSON.stringify({ kind, solution })}\n`);
