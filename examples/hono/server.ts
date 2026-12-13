import { Hono } from 'hono';
import {
  createClearance,
  createGate,
  createKelid,
  createRisk,
  memoryStore,
} from '@tejaratshayan/kelid';
import { kelidWeb, kelidWebGate } from '@tejaratshayan/kelid/http';

const store = memoryStore();
const kelid = createKelid({
  secret: process.env.KELID_SECRET ?? 'change-me-to-a-long-random-string',
  store,
  checkbox: true, // opt-in "I'm not a robot" level between the invisible proof of work and a puzzle
});
const risk = createRisk({ store });
const clearance = createClearance({ store, risk, costlyBudget: 3 });
const gate = createGate({ kelid, risk, store, clearance });

const app = new Hono();

// A fetch Request has no client address: kelidWeb and kelidWebGate need `ip` or `trustProxy: true`.
// `trustProxy` reads the right-most X-Forwarded-For entry; use it only behind a proxy you control,
// otherwise pass `ip: (request) => ...` (e.g. from your runtime's connection info).
const clientIpOf = (request: Request): string =>
  request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? 'unknown';

// 1. Challenge endpoint (same Web Standard handler also works as Next.js App Router `export const POST = ...`)
const challengeHandler = kelidWeb(gate, {
  actions: ['login', 'comment', 'send-sms'],
  trustProxy: true,
});
app.post('/kelid/challenge', (c) => challengeHandler(c.req.raw));

// 2. Protected route using kelidWebGate
const guardLogin = kelidWebGate({
  gate,
  action: 'login',
  trustProxy: true,
  keys: (body) => ({
    account: typeof body.user === 'string' ? body.user : undefined,
    subject: typeof body.user === 'string' ? body.user : undefined,
  }),
});

app.post('/login', async (c) => {
  const body = (await c.req.json()) as Record<string, unknown>;
  const check = await guardLogin(c.req.raw, body);
  if (!check.ok) return check.response;

  const ok = body.user === 'alice' && body.password === 'correct horse';
  await gate.recordOutcome(
    {
      action: 'login',
      keys: { ip: clientIpOf(c.req.raw), account: String(body.user ?? '') },
      signals: body.kelidSignals as never,
    },
    ok ? 'success' : 'failure',
  );
  return c.json({ ok }, ok ? 200 : 401);
});

// Everybody gets at least the checkbox here. A doubtful box is answered with
// { error: 'challenge_required', level: 'captcha' }: call `element.escalate()` in the browser.
const guardComment = kelidWebGate({
  gate,
  action: 'comment',
  trustProxy: true,
  minLevel: 'checkbox',
});

app.post('/comment', async (c) => {
  const body = (await c.req.json()) as Record<string, unknown>;
  const check = await guardComment(c.req.raw, body);
  if (!check.ok) return check.response;
  return c.json({ posted: true });
});

export default app;
