import { describe, expect, it, vi } from 'vitest';
import {
  clientIp,
  createGate,
  createKelid,
  createRisk,
  forwardedClientIp,
  handleChallengeRequest,
  kelidExpress,
  kelidFastify,
  kelidFastifyGate,
  kelidGate,
  kelidWeb,
  kelidWebGate,
  memoryStore,
  outcomeOfStatus,
  parseSignals,
} from '../src/index.js';
import type { ExpressRequest, ExpressResponse } from '../src/index.js';
import { fakeClock, knownPuzzle, SECRET, solve } from './support.js';

function setup() {
  const clock = fakeClock();
  const store = memoryStore({ clock });
  const kelid = createKelid({
    secret: SECRET,
    store,
    clock,
    puzzleSource: knownPuzzle,
    pow: { difficulty: 200 },
  });
  const risk = createRisk({ store, clock });
  const gate = createGate({ kelid, risk, store, clock });
  return { clock, kelid, gate, store };
}

describe('handleChallengeRequest', () => {
  it('validates the body at the trust boundary', async () => {
    const { kelid } = setup();
    const call = (body: unknown, options = {}) =>
      handleChallengeRequest(kelid, body, { ip: '1.2.3.4' }, options);
    expect((await call(undefined)).status).toBe(400);
    expect((await call({})).status).toBe(400);
    expect((await call({ action: 'x'.repeat(200) })).status).toBe(400);
    expect((await call({ action: 'a', avoid: 'nope' })).status).toBe(400);
    expect((await call({ action: 'a', level: 'nope' })).status).toBe(400);
    expect((await call({ action: 'a', deviceId: 5 })).status).toBe(400);
    expect((await call({ action: 'other' }, { actions: ['login'] })).status).toBe(400);
    const ok = await call({ action: 'login', avoid: 'rotate' }, { actions: ['login'] });
    expect(ok.status).toBe(200);
    expect(ok.headers['Cache-Control']).toBe('no-store');
    expect((ok.body as { type: string }).type).not.toBe('rotate');
  });

  it('answers 429 with Retry-After when the gate rate limits issuance', async () => {
    const { gate } = setup();
    let last;
    for (let i = 0; i < 21; i += 1)
      last = await handleChallengeRequest(gate, { action: 'login' }, { ip: '9.9.9.9' });
    expect(last?.status).toBe(429);
    expect(Number(last?.headers['Retry-After'])).toBeGreaterThan(0);
  });

  it('does not trust X-Forwarded-For unless told to', () => {
    const req = { ip: '10.0.0.1', headers: { 'x-forwarded-for': '6.6.6.6, 7.7.7.7' } };
    expect(clientIp(req)).toBe('10.0.0.1');
    expect(clientIp(req, { trustProxy: true })).toBe('7.7.7.7');
  });

  it('reduces the trusted X-Forwarded-For entry to an IP address, or falls back to the socket', () => {
    const forwarded = (value: string | string[] | undefined) =>
      clientIp({ ip: '10.0.0.1', headers: { 'x-forwarded-for': value } }, { trustProxy: true });
    expect(forwarded('1.2.3.4')).toBe('1.2.3.4');
    expect(forwarded('9.9.9.9, 1.2.3.4:51234')).toBe('1.2.3.4');
    expect(forwarded('[::1]:80')).toBe('::1');
    expect(forwarded('[2001:db8::1]')).toBe('2001:db8::1');
    expect(forwarded('2001:db8::1')).toBe('2001:db8::1');
    expect(forwarded(['5.5.5.5', '6.6.6.6'])).toBe('6.6.6.6');
    expect(forwarded(' 1.2.3.4 ')).toBe('1.2.3.4');
    // Junk never becomes the key: the connection address is used.
    for (const junk of [
      'not-an-ip',
      'example.com',
      '999.1.1.1',
      '1.2.3.4:99999x',
      '',
      '1.2.3.4,',
      'fe80::1%eth0',
      '[::1',
      undefined,
    ]) {
      expect(forwarded(junk)).toBe('10.0.0.1');
    }
    expect(forwardedClientIp('1.2.3.4:80')).toBe('1.2.3.4');
    expect(forwardedClientIp('junk')).toBeUndefined();
    expect(
      clientIp(
        { headers: { 'x-forwarded-for': 'junk' }, socket: { remoteAddress: '8.8.8.8' } },
        { trustProxy: true },
      ),
    ).toBe('8.8.8.8');
  });

  it('the Web adapter uses the same address rules', async () => {
    const { gate } = setup();
    const seen: (string | undefined)[] = [];
    const spyGate = {
      ...gate,
      enforce: (request: { keys: { ip?: string } }) => {
        seen.push(request.keys.ip);
        return Promise.reject(new Error('stop'));
      },
    };
    const run = async (header: string) => {
      const check = kelidWebGate({ gate: spyGate as never, action: 'login', trustProxy: true });
      await check(
        new Request('https://example.test/x', { headers: { 'X-Forwarded-For': header } }),
        {},
      ).catch(() => undefined);
    };
    await run('1.2.3.4:51234');
    await run('[::1]:80');
    await run('junk');
    expect(seen).toEqual(['1.2.3.4', '::1', 'unknown']);
  });
});

function fakeRes() {
  const res = {
    code: 200,
    headers: {} as Record<string, string>,
    payload: undefined as unknown,
    status(code: number) {
      res.code = code;
      return res;
    },
    set(h: Record<string, string>) {
      Object.assign(res.headers, h);
      return res;
    },
    json(body: unknown) {
      res.payload = body;
      return res;
    },
  };
  return res;
}

describe('outcome reporting from the response status', () => {
  it('maps 2xx/3xx to success, 401/403/422 to failure and reports nothing otherwise', () => {
    for (const status of [200, 201, 204, 301, 302, 304, 399]) {
      expect(outcomeOfStatus(status)).toBe('success');
    }
    for (const status of [401, 403, 422]) expect(outcomeOfStatus(status)).toBe('failure');
    for (const status of [100, 400, 404, 409, 429, 500, 502, 503]) {
      expect(outcomeOfStatus(status)).toBeUndefined();
    }
  });

  it('kelidGate with recordOutcome reports only what the status proves', async () => {
    const outcomes: string[] = [];
    const stubGate = {
      enforce: () => Promise.resolve({ ok: true }),
      recordOutcome: vi.fn((_request: unknown, outcome: string) => {
        outcomes.push(outcome);
        return Promise.resolve();
      }),
    };
    const guard = kelidGate({ gate: stubGate as never, action: 'login', recordOutcome: true });
    for (const status of [200, 302, 401, 403, 422, 400, 404, 409, 429, 500]) {
      let finish: () => void = () => undefined;
      const res = {
        statusCode: status,
        on: (_event: string, fn: () => void) => void (finish = fn),
        status: () => res,
        set: () => res,
        json: () => res,
      };
      await new Promise<void>((resolve) =>
        guard({ headers: {}, on: () => undefined, body: {} } as never, res as never, () =>
          resolve(),
        ),
      );
      finish();
    }
    expect(outcomes).toEqual(['success', 'success', 'failure', 'failure', 'failure']);
  });
});

describe('Express helpers', () => {
  it('serves the challenge route and passes everything else on', async () => {
    const { gate } = setup();
    const middleware = kelidExpress(gate);
    const res = fakeRes();
    await new Promise<void>((resolve) => {
      const done = res.json.bind(res);
      res.json = (b: unknown) => {
        done(b);
        resolve();
        return res;
      };
      middleware(
        {
          method: 'POST',
          path: '/kelid/challenge',
          headers: {},
          ip: '1.1.1.1',
          body: { action: 'login' },
        } as ExpressRequest,
        res as ExpressResponse,
        () => resolve(),
      );
    });
    expect(res.code).toBe(200);
    expect((res.payload as { id: string }).id).toMatch(/^[0-9a-f]{32}$/);
    let passed = false;
    middleware(
      { method: 'GET', path: '/x', headers: {} } as ExpressRequest,
      fakeRes() as ExpressResponse,
      () => {
        passed = true;
      },
    );
    expect(passed).toBe(true);
  });

  it('kelidGate answers 403 until a valid solution arrives, then sets req.kelid', async () => {
    const { gate, clock } = setup();
    const guard = kelidGate({
      gate,
      action: 'send-sms',
      minLevel: 'captcha',
      cost: 1,
      keys: () => ({ account: 'a' }),
    });
    const run = (req: Partial<ExpressRequest>) =>
      new Promise<{ res: ReturnType<typeof fakeRes>; req: ExpressRequest; nexted: boolean }>(
        (resolve) => {
          const res = fakeRes();
          const request = {
            method: 'POST',
            headers: { 'user-agent': 'Mozilla/5.0 Chrome' },
            ip: '5.5.5.5',
            ...req,
          } as ExpressRequest;
          const done = res.json.bind(res);
          res.json = (b: unknown) => {
            done(b);
            resolve({ res, req: request, nexted: false });
            return res;
          };
          guard(request, res as ExpressResponse, () =>
            resolve({ res, req: request, nexted: true }),
          );
        },
      );
    const signals = { deviceId: 'dev', jsOk: true, fillTimeMs: 5000 };
    const first = await run({ body: { kelidSignals: signals } });
    expect(first.res.code).toBe(403);
    expect(first.res.payload).toMatchObject({
      error: 'challenge_required',
      level: 'captcha',
      action: 'send-sms',
    });
    const challenge = await gate.challenge({ action: 'send-sms', ip: '5.5.5.5', deviceId: 'dev' });
    clock.advance(5000);
    const second = await run({ body: { kelidSignals: signals, kelid: await solve(challenge) } });
    expect(second.nexted).toBe(true);
    expect(second.req.kelid?.level).toBe('captcha');
  });
});

describe('Fastify helpers', () => {
  it('registers the route and a preHandler gate', async () => {
    const { gate } = setup();
    const routes = new Map<string, (req: never, reply: never) => Promise<unknown>>();
    kelidFastify(
      { post: (path, handler) => void routes.set(path, handler as never) },
      { kelid: gate },
    );
    const sent: { code?: number; body?: unknown } = {};
    const reply = {
      status(code: number) {
        sent.code = code;
        return reply;
      },
      headers() {
        return reply;
      },
      send(body: unknown) {
        sent.body = body;
        return reply;
      },
    };
    await routes.get('/kelid/challenge')?.(
      { body: { action: 'login' }, headers: {}, ip: '2.2.2.2' } as never,
      reply as never,
    );
    expect(sent.code).toBe(200);
    const hook = kelidFastifyGate({ gate, action: 'login', minLevel: 'captcha' });
    await hook({ body: {}, headers: {}, ip: '2.2.2.2' } as never, reply as never);
    expect(sent.code).toBe(403);
    expect(sent.body).toMatchObject({ error: 'challenge_required' });
  });
});

describe('Web Standard (Fetch API) helpers', () => {
  it('kelidWeb serves POST challenges, rejects non-POST and bad JSON, and enforces action allow-list', async () => {
    const { gate } = setup();
    const handler = kelidWeb(gate, { actions: ['login'], trustProxy: true });

    const getRes = await handler(new Request('https://example.test/kelid/challenge'));
    expect(getRes.status).toBe(405);

    const badJson = await handler(
      new Request('https://example.test/kelid/challenge', { method: 'POST', body: '{bad' }),
    );
    expect(badJson.status).toBe(400);

    const ok = await handler(
      new Request('https://example.test/kelid/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '1.1.1.1, 4.4.4.4' },
        body: JSON.stringify({ action: 'login' }),
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    const challenge = (await ok.json()) as { id: string; level: string };
    expect(challenge.id).toMatch(/^[0-9a-f]{32}$/);
    expect(challenge.level).toBe('captcha');
  });

  it('kelidWebGate returns a 403 Response until a valid solution arrives', async () => {
    const { gate, clock } = setup();
    const check = kelidWebGate({
      gate,
      action: 'send-sms',
      minLevel: 'captcha',
      cost: 1,
      trustProxy: true,
    });
    const signals = { deviceId: 'web-dev', jsOk: true, fillTimeMs: 4000 };
    const makeReq = () =>
      new Request('https://example.test/send-sms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 Chrome',
          'X-Forwarded-For': '8.8.8.8',
        },
      });

    const first = await check(makeReq(), { kelidSignals: signals });
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.response.status).toBe(403);
      expect(await first.response.json()).toMatchObject({
        error: 'challenge_required',
        level: 'captcha',
        action: 'send-sms',
      });
    }

    const challenge = await gate.challenge({
      action: 'send-sms',
      ip: '8.8.8.8',
      deviceId: 'web-dev',
    });
    clock.advance(5000);
    const second = await check(makeReq(), {
      kelidSignals: signals,
      kelid: await solve(challenge),
    });
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.result.level).toBe('captcha');
  });

  it('kelidWeb rejects oversized bodies with 413 without buffering the whole stream, and parseSignals sanitizes untrusted input', async () => {
    const { gate } = setup();
    const handler = kelidWeb(gate, { maxBodyBytes: 64, trustProxy: true });

    // Oversized Content-Length rejected immediately
    const byHeader = await handler(
      new Request('https://example.test/kelid/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': '999999' },
        body: '{}',
      }),
    );
    expect(byHeader.status).toBe(413);

    // Oversized streamed body without Content-Length stops reading and returns 413
    const byStream = await handler(
      new Request('https://example.test/kelid/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', pad: 'x'.repeat(256) }),
      }),
    );
    expect(byStream.status).toBe(413);

    // parseSignals drops malformed types and oversized deviceId
    expect(parseSignals(null)).toBeUndefined();
    expect(parseSignals('not-an-object')).toBeUndefined();
    expect(
      parseSignals({
        deviceId: 12345,
        fillTimeMs: -50,
        webdriver: 'yes',
        jsOk: 1,
      }),
    ).toBeUndefined();
    expect(parseSignals({ deviceId: 'a'.repeat(129), jsOk: true })).toEqual({
      deviceId: undefined,
      fillTimeMs: undefined,
      webdriver: undefined,
      jsOk: true,
    });
    expect(
      parseSignals({ deviceId: 'dev-1', fillTimeMs: 1200, webdriver: false, jsOk: true }),
    ).toEqual({
      deviceId: 'dev-1',
      fillTimeMs: 1200,
      webdriver: false,
      jsOk: true,
    });
  });
});
