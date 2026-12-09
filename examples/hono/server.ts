import { Hono } from 'hono';
import { createClearance, createGate, createKelid, createRisk, memoryStore } from 'kelid';
import { kelidWeb, kelidWebGate } from 'kelid/http';

const store = memoryStore();
const kelid = createKelid({
  secret: process.env.KELID_SECRET ?? 'change-me-to-a-long-random-string',
  store,
});
const risk = createRisk({ store });
const clearance = createClearance({ store, risk, costlyBudget: 3 });
const gate = createGate({ kelid, risk, store, clearance });

const app = new Hono();

// 1. Challenge endpoint (same Web Standard handler also works as Next.js App Router `export const POST = ...`)
const challengeHandler = kelidWeb(gate, { actions: ['login', 'send-sms'], trustProxy: true });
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
      keys: { ip: c.req.header('x-forwarded-for') ?? 'unknown', account: String(body.user ?? '') },
      signals: body.kelidSignals as never,
    },
    ok ? 'success' : 'failure',
  );
  return c.json({ ok }, ok ? 200 : 401);
});

export default app;
