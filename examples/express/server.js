// Run: npm run build (at the repository root), then `npm start -w kelid-example-express`.
// Set REDIS_URL to share state between several instances (needs `npm i ioredis`).
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  createClearance,
  createGate,
  createKelid,
  createRisk,
  KelidGateError,
  memoryStore,
  redisStore,
} from '@tejaratshayan/kelid';
import { kelidExpress, kelidGate, parseSignals } from '@tejaratshayan/kelid/http';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// 1. The store: memory for one process, Redis/Valkey for several.
let store = memoryStore();
if (process.env.REDIS_URL) {
  const { Redis } = await import('ioredis');
  store = redisStore(new Redis(process.env.REDIS_URL));
}

// 2. The layers: puzzle + proof of work + motion check (kelid), risk scoring, clearance, rate limits (gate).
const kelid = createKelid({
  secret: process.env.KELID_SECRET ?? 'change-me-to-a-long-random-string',
  store,
  locale: 'en',
  // Opt-in "I'm not a robot" level between the invisible proof of work and the puzzle.
  // A doubtful box is answered with a puzzle (challenge_required, level captcha), not a failure.
  checkbox: true,
});
const risk = createRisk({ store });
const clearance = createClearance({ store, risk, costlyBudget: 3 });
const gate = createGate({ kelid, risk, store, clearance });

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use(kelidExpress(gate)); // POST /kelid/challenge, rate limited per IP, network and device

// The web component, straight from the package (a CDN or your own bundler works as well).
app.get('/kelid.js', (_req, res) => {
  res.sendFile(
    join(dirname(require.resolve('@tejaratshayan/kelid-web/package.json')), 'dist', 'kelid.min.js'),
  );
});
app.use(express.static(join(here, 'public')));

// 3. Protect a route. The middleware answers 403 {error:'challenge_required', level} or 429 itself.
const USERS = new Map([['alice', 'correct horse']]);
app.post(
  '/login',
  kelidGate({
    gate,
    action: 'login',
    keys: (req) => ({ account: req.body?.user, subject: req.body?.user }),
  }),
  async (req, res) => {
    const ok = USERS.get(req.body?.user) === req.body?.password;
    // Report the outcome: failures raise the next score, a success trusts the device.
    await gate.recordOutcome(
      {
        action: 'login',
        keys: { ip: req.ip, account: req.body?.user },
        signals: req.body?.kelidSignals,
      },
      ok ? 'success' : 'failure',
    );
    res.status(ok ? 200 : 401).json({ ok });
  },
);

// A low-stakes action: everybody gets at least the checkbox (a puzzle for doubtful answers).
// A checkbox is cheap to fake, so never use it alone for something costly (see the next route).
app.post('/comment', kelidGate({ gate, action: 'comment', minLevel: 'checkbox' }), (req, res) =>
  res.json({ posted: true, level: req.kelid?.level }),
);

// A costly action: always needs a puzzle, and one solved puzzle covers only 3 sends.
app.post(
  '/send-sms',
  kelidGate({ gate, action: 'send-sms', minLevel: 'captcha', cost: 1 }),
  (req, res) => res.json({ sent: true, cleared: req.kelid?.cleared === true }),
);

// Alternative for people who cannot solve a puzzle or tick a box (WCAG 2.2 SC 3.3.8): your own
// one-time code by SMS or e-mail. Kelid cannot send it, you can.
app.post('/login/otp', async (req, res) => {
  const { user, code } = req.body ?? {};
  // DEMO ONLY: a real app generated and sent a random code and compares it (constant time, with
  // its own attempt limit). The fixed code here only keeps the example runnable.
  const codeIsValid = USERS.has(user) && code === '000000';
  if (!codeIsValid) return res.status(401).json({ ok: false });
  // Call passOutOfBand ONLY after your own verification succeeded, never on a client's say-so.
  // It leaves one single-use pass for this action, device and account; repeat the login after it.
  await gate.passOutOfBand({
    action: 'login',
    keys: { ip: req.ip, account: user },
    signals: parseSignals(req.body?.kelidSignals),
  });
  res.json({ ok: true, next: 'repeat the login without a solution' });
});

// Errors the helpers did not handle.
app.use((error, _req, res, _next) => {
  if (error instanceof KelidGateError)
    return res.status(error.status).set(error.headers).json(error.body);
  console.error(error);
  res.status(500).json({ error: 'internal' });
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`Kelid express example: http://localhost:${port}`));
