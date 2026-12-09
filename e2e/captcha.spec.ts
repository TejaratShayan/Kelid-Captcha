import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createKelid, handleChallengeRequest, memoryStore } from '../packages/kelid/dist/index.js';

// Minimal valid 1x1 PNG (gray pixel) for deterministic E2E rotate puzzles.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const BUNDLE_PATH = resolve(process.cwd(), 'packages/web/dist/kelid.all.min.js');

interface TestServer {
  url: string;
  close: () => Promise<void>;
}

async function startTestServer(): Promise<TestServer> {
  const bundle = readFileSync(BUNDLE_PATH, 'utf8');
  const store = memoryStore();
  const kelid = createKelid({
    secret: 'e2e-test-secret-with-plenty-of-entropy-0123456789',
    store,
    accessible: true,
    pow: { difficulty: 800 },
    minSolveMs: 0,
    puzzleSource: async () => ({
      type: 'rotate',
      image: TINY_PNG,
      width: 240,
      height: 240,
      answer: { kind: 'rotate', shownAngle: 270, tolerance: 18 },
    }),
  });

  const html = (params: URLSearchParams): string => {
    const locale = params.get('locale') ?? 'en';
    const theme = params.get('theme') ?? 'light';
    const accessible = params.get('accessible') === '1' ? ' accessible' : '';
    return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <title>Kelid E2E</title>
</head>
<body>
  <kelid-captcha
    id="captcha"
    endpoint="/kelid/challenge"
    action="login"
    locale="${locale}"
    theme="${theme}"${accessible}
  ></kelid-captcha>
  <pre id="result"></pre>
  <script type="module" src="/kelid.all.min.js"></script>
  <script>
    const el = document.getElementById('captcha');
    el.addEventListener('kelid-solved', async (ev) => {
      const res = await fetch('/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ solution: ev.detail, signals: el.signals }),
      });
      document.getElementById('result').textContent = JSON.stringify(await res.json());
    });
  </script>
</body>
</html>`;
  };

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'GET' && url.pathname === '/kelid.all.min.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(bundle);
      return;
    }

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/csp')) {
      const headers: Record<string, string> = { 'Content-Type': 'text/html; charset=utf-8' };
      if (url.pathname === '/csp') {
        headers['Content-Security-Policy'] =
          // No inline styles at all: the widget must style itself through a constructable sheet.
          "default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self'; worker-src 'none'";
      }
      res.writeHead(200, headers);
      res.end(html(url.searchParams));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/test-expected') {
      const id = url.searchParams.get('id') ?? '';
      const raw = await store.get(`challenge:${id}`);
      const parsed = raw ? (JSON.parse(raw) as { puzzle?: { expected?: string } }) : {};
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ expected: parsed.puzzle?.expected ?? null }));
      return;
    }

    if (
      req.method === 'POST' &&
      (url.pathname === '/kelid/challenge' || url.pathname === '/verify')
    ) {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;

      if (url.pathname === '/kelid/challenge') {
        const out = await handleChallengeRequest(kelid, body, { ip: '127.0.0.1' });
        res.writeHead(out.status, { ...out.headers, 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out.body));
        return;
      }

      const signals = body.signals as { deviceId?: string } | undefined;
      const verdict = await kelid.verify(body.solution, {
        action: 'login',
        bindTo: signals?.deviceId ? `dev:${signals.deviceId}` : 'ip:127.0.0.1',
      });
      res.writeHead(verdict.ok ? 200 : 403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(verdict.ok ? { ok: true } : { ok: false, reason: verdict.reason }));
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      await kelid.close();
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    },
  };
}

let srv: TestServer;

test.beforeAll(async () => {
  srv = await startTestServer();
});

test.afterAll(async () => {
  await srv.close();
});

test('solves rotate puzzle with real Web Worker PoW and verifies on server', async ({ page }) => {
  await page.goto(`${srv.url}/?locale=en`);
  const rightBtn = page.locator('[data-testid="rotate-right"]');
  await expect(rightBtn).toBeVisible();

  // shownAngle = 270° -> 6 clicks of +15° = 90° -> 270 + 90 = 360° (upright).
  for (let i = 0; i < 6; i += 1) {
    await rightBtn.click();
    await page.waitForTimeout(40);
  }
  await page.locator('[data-testid="kelid-confirm"]').click();

  await expect(page.locator('[data-testid="kelid-verified"]')).toBeVisible();
  await expect(page.locator('#result')).toHaveText('{"ok":true}');
});

test('renders RTL in Persian (fa) and Arabic (ar) with localized titles', async ({ page }) => {
  await page.goto(`${srv.url}/?locale=fa`);
  const root = page.locator('kelid-captcha .root');
  await expect(root).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('kelid-captcha .title')).toHaveText('تأیید امنیتی');

  await page.goto(`${srv.url}/?locale=ar`);
  await expect(root).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('kelid-captcha .title')).toHaveText('تحقق أمني');
});

test('switching theme preserves in-progress puzzle state', async ({ page }) => {
  await page.goto(`${srv.url}/?theme=light`);
  const rightBtn = page.locator('[data-testid="rotate-right"]');
  const confirmBtn = page.locator('[data-testid="kelid-confirm"]');
  await expect(rightBtn).toBeVisible();
  await expect(confirmBtn).toBeDisabled();

  await rightBtn.click();
  await rightBtn.click();
  await expect(confirmBtn).toBeEnabled();

  await page.evaluate(() => {
    document.getElementById('captcha')?.setAttribute('theme', 'dark');
  });
  await expect(confirmBtn).toBeEnabled();
});

test('strict CSP (worker-src none) falls back to main-thread PoW and verifies', async ({
  page,
}) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text()) && !/worker/i.test(message.text())) {
      violations.push(message.text());
    }
  });
  await page.goto(`${srv.url}/csp?locale=en`);
  const rightBtn = page.locator('[data-testid="rotate-right"]');
  await expect(rightBtn).toBeVisible();

  for (let i = 0; i < 6; i += 1) {
    await rightBtn.click();
    await page.waitForTimeout(40);
  }
  await page.locator('[data-testid="kelid-confirm"]').click();

  await expect(page.locator('[data-testid="kelid-verified"]')).toBeVisible();
  await expect(page.locator('#result')).toHaveText('{"ok":true}');
  expect(violations).toEqual([]);
});

test('opt-in accessible non-visual challenge verifies end-to-end', async ({ page }) => {
  await page.goto(`${srv.url}/?locale=en&accessible=1`);
  const toggle = page.locator('[data-testid="kelid-accessible-toggle"]');
  await expect(toggle).toBeVisible();
  await toggle.click();

  const prompt = page.locator('[data-testid="accessible-prompt"]');
  await expect(prompt).toBeVisible();

  const challengeId = await page.evaluate(
    () =>
      (document.getElementById('captcha') as { challenge?: { id: string } } | null)?.challenge?.id,
  );
  expect(challengeId).toBeTruthy();

  const res = await page.request.get(`${srv.url}/test-expected?id=${challengeId}`);
  const { expected } = (await res.json()) as { expected: string };
  expect(expected).toBeTruthy();

  const input = page.locator('[data-testid="accessible-input"]');
  await input.fill(expected);
  await input.press('Enter');

  await expect(page.locator('[data-testid="kelid-verified"]')).toBeVisible();
  await expect(page.locator('#result')).toHaveText('{"ok":true}');
});
