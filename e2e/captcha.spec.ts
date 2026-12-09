import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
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
    checkbox: true,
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
    const level = params.get('level') ?? 'captcha';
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
    level="${level}"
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
        body: JSON.stringify({ solution: ev.detail, signals: el.signals, required: '${level}' }),
      });
      const out = await res.json();
      document.getElementById('result').textContent = JSON.stringify(out);
      // Only the server's yes makes the widget say "Verified".
      if (out.ok) el.confirm();
      // A doubtful checkbox: the same widget moves on to a puzzle.
      if (out.reason === 'escalate') await el.escalate();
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
        ...(body.required === 'checkbox' && { required: 'checkbox' as const }),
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

  await expect(page.locator('[data-testid="kelid-verified"]')).toHaveText(/Verified|تأیید شد/);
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

  await expect(page.locator('[data-testid="kelid-verified"]')).toHaveText(/Verified|تأیید شد/);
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

  await expect(page.locator('[data-testid="kelid-verified"]')).toHaveText(/Verified|تأیید شد/);
  await expect(page.locator('#result')).toHaveText('{"ok":true}');
});

test.describe('checkbox level', () => {
  /** Moves the mouse like a hand: slow-fast-slow along a curve, with real pauses between samples. */
  async function approach(page: Page, steps: number, curvy: boolean) {
    const box = await page.locator('[data-testid="checkbox-control"]').boundingBox();
    if (box === null) throw new Error('checkbox not visible');
    // Start outside the widget so only the way in is recorded.
    await page.mouse.move(box.x + box.width + 40, box.y - 60);
    const from = { x: box.x + 8, y: box.y + box.height * 0.8 };
    const to = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.5 };
    await page.mouse.move(from.x, from.y);
    const started = Date.now();
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const eased = 10 * t ** 3 - 15 * t ** 4 + 6 * t ** 5;
      const wobble = curvy ? 7 * Math.sin(eased * Math.PI) : 0;
      await page.mouse.move(
        from.x + (to.x - from.x) * eased,
        from.y + (to.y - from.y) * eased + wobble,
      );
      await page.waitForTimeout(18 + (i % 4) * 5);
    }
    // The widget measures how long the box was on screen: be a person who took a moment.
    await page.waitForTimeout(Math.max(0, 900 - (Date.now() - started)));
    await page.mouse.down();
    await page.mouse.up();
  }

  test('a hand-like approach passes with the real proof of work', async ({ page }) => {
    await page.goto(`${srv.url}/?level=checkbox`);
    const control = page.locator('[data-testid="checkbox-control"]');
    await expect(control).toBeVisible();
    await expect(control).toHaveAttribute('role', 'checkbox');
    await expect(control).toHaveAttribute('aria-checked', 'false');
    await approach(page, 36, true);
    await expect(control).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#result')).toHaveText('{"ok":true}');
  });

  test('activates with the keyboard and is localized', async ({ page }) => {
    await page.goto(`${srv.url}/?level=checkbox&locale=fa`);
    await expect(page.locator('kelid-captcha .cb-label')).toHaveText('من ربات نیستم');
    await expect(page.locator('kelid-captcha .root')).toHaveAttribute('dir', 'rtl');
    await page.waitForTimeout(800);
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-testid="checkbox-control"]')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.locator('[data-testid="checkbox-control"]')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.locator('#result')).toHaveText('{"ok":true}');
  });

  test('a straight, instant approach is doubtful: the same widget shows a puzzle that passes', async ({
    page,
  }) => {
    await page.goto(`${srv.url}/?level=checkbox`);
    await expect(page.locator('[data-testid="checkbox-control"]')).toBeVisible();
    await approach(page, 3, false);
    await expect(page.locator('#result')).toHaveText('{"ok":false,"reason":"escalate"}');
    await expect(page.locator('[data-testid="rotate-right"]')).toBeVisible();
    await expect(page.locator('[data-testid="kelid-note"]')).toHaveText('Please solve the puzzle');
    await expect(page.locator('[data-testid="checkbox-control"]')).toHaveCount(0);

    const rightBtn = page.locator('[data-testid="rotate-right"]');
    for (let i = 0; i < 6; i += 1) {
      await rightBtn.click();
      await page.waitForTimeout(40);
    }
    await page.locator('[data-testid="kelid-confirm"]').click();
    await expect(page.locator('#result')).toHaveText('{"ok":true}');
  });
});
