// Framework-free server for the vanilla page: only node:http and the `@tejaratshayan/kelid` package.
// Run: npm run build (at the repository root), then `node examples/vanilla/serve.mjs`.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createKelid,
  handleChallengeRequest,
  memoryStore,
} from '../../packages/kelid/dist/index.js';

const here = dirname(fileURLToPath(import.meta.url));
// `checkbox: true` adds the "I'm not a robot" level (proof of work plus a click the server checks).
const kelid = createKelid({
  secret: 'change-me-to-a-long-random-string',
  store: memoryStore(),
  checkbox: true,
});

async function readJson(request, limit = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error('body too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

const send = (response, status, body, type = 'application/json') => {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

const port = Number(process.env.PORT ?? 3010);

createServer(async (request, response) => {
  try {
    if (request.method === 'POST' && request.url === '/kelid/challenge') {
      // Rate limit this endpoint in a real application (see the README).
      const result = await handleChallengeRequest(kelid, await readJson(request), {
        ip: request.socket.remoteAddress ?? 'unknown',
        userAgent: request.headers['user-agent'],
      });
      return send(response, result.status, result.body);
    }
    if (request.method === 'POST' && request.url === '/submit') {
      const body = await readJson(request);
      // Verify inside your own route: same action, same binding as the challenge.
      const verdict = await kelid.verify(body.kelid, {
        action: 'contact',
        bindTo: `dev:${body.deviceId}`,
        required: 'checkbox', // a solved puzzle satisfies a checkbox requirement too
      });
      if (verdict.ok) return send(response, 200, { ok: true });
      // A doubtful box is not a failure: ask for a puzzle in the same widget (client: escalate()).
      if (verdict.reason === 'escalate') {
        return send(response, 403, { ok: false, error: 'challenge_required', level: 'captcha' });
      }
      return send(response, 403, { ok: false, reason: verdict.reason });
    }
    if (request.url === '/kelid.min.js') {
      return send(
        response,
        200,
        await readFile(join(here, '../../packages/web/dist/kelid.min.js')),
        'text/javascript',
      );
    }
    if (request.url === '/' || request.url === '/index.html') {
      return send(
        response,
        200,
        await readFile(join(here, 'index.html')),
        'text/html; charset=utf-8',
      );
    }
    send(response, 404, { error: 'not_found' });
  } catch {
    send(response, 400, { error: 'bad_request' });
  }
}).listen(port, () => console.log(`Kelid vanilla example: http://localhost:${port}`));
