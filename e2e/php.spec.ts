// End-to-end tests of the PHP server (examples/php) through the REAL <kelid-captcha> element in
// Chromium: real proof-of-work worker, real pointer and keyboard input, real SQLite store.
//
// The example server runs with KELID_E2E=1, which adds `GET /__e2e/answer?id=`: the stored answer of
// a challenge (private and loopback clients only), because a test cannot read a picture like a
// person. The test then drives the element the way a person would: drags the slider piece, taps
// the odd one out, turns the picture with the keyboard.
//
// playwright.config.ts starts the server (PHP on the host, or the `kelid-php-dev` image with
// KELID_E2E_PHP=docker) and defines the `php` project only when PHP can be run.
import { expect, test, type Page } from '@playwright/test';

interface StoredAnswer {
  kind: string;
  x?: number;
  y?: number;
  start?: { x: number; y: number };
  shownAngle?: number;
  target?: { x: number; y: number };
}

interface Picture {
  id: string;
  type: string;
  width: number;
  height: number;
}

const CAPTCHA = '#contact-captcha';
const PAGE_ORIGIN = `http://127.0.0.1:${process.env.KELID_E2E_PHP_PORT ?? 18788}`;

/** The contact form's element (the page has a second, hidden one for the gate demo). */
const widget = (page: Page) => page.locator(CAPTCHA);

/** Waits for the element to show a challenge and returns its public part. */
async function currentPicture(page: Page, timeout?: number): Promise<Picture> {
  const handle = await page.waitForFunction(
    (selector) => {
      const element = document.querySelector(selector) as {
        challenge?: { id: string; type?: string; width?: number; height?: number };
      } | null;
      const challenge = element?.challenge;
      return challenge?.type === undefined ? null : challenge;
    },
    CAPTCHA,
    { timeout },
  );
  const value = (await handle.jsonValue()) as Picture;
  return { id: value.id, type: value.type, width: value.width, height: value.height };
}

/**
 * Opens the page with the server drawing only `wanted` puzzles: the example server, started with
 * KELID_E2E=1, reads the type from the cookie `kelid-e2e-type` (it normally rotates all types).
 */
async function openWith(page: Page, wanted: string): Promise<Picture> {
  await page.context().addCookies([{ name: 'kelid-e2e-type', value: wanted, url: PAGE_ORIGIN }]);
  // The element does not retry a challenge request that timed out (a PHP worker on a loaded
  // machine can be slow): load the page again, like a person would.
  for (let attempt = 1; ; attempt += 1) {
    await page.goto('/');
    try {
      const picture = await currentPicture(page, 25_000);
      expect(picture.type).toBe(wanted);
      return picture;
    } catch (error) {
      if (attempt >= 3) throw error;
    }
  }
}

/** The picture the element shows once it is a rotate puzzle (after "another puzzle"). */
async function rotatePicture(page: Page): Promise<Picture> {
  await page.waitForFunction(
    (selector) =>
      (document.querySelector(selector) as { challenge?: { type?: string } }).challenge?.type ===
      'rotate',
    CAPTCHA,
  );
  return currentPicture(page);
}

async function storedAnswer(page: Page, id: string): Promise<StoredAnswer> {
  const response = await page.request.get(`/__e2e/answer?id=${id}`);
  expect(response.ok()).toBe(true);
  const { answer } = (await response.json()) as { answer: StoredAnswer | null };
  expect(answer).not.toBeNull();
  return answer as StoredAnswer;
}

/** A hand-like path: slow, fast, slow along a slightly curved line, with real pauses between samples. */
async function dragLikeAPerson(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  await page.mouse.move(from.x - 30, from.y - 20);
  await page.mouse.move(from.x, from.y, { steps: 4 });
  await page.waitForTimeout(120);
  await page.mouse.down();
  const steps = 34;
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const direction = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const eased = 10 * t ** 3 - 15 * t ** 4 + 6 * t ** 5;
    // An arc, not a ruler line: the motion check refuses perfectly straight drags.
    const arc = (6 + length * 0.06) * Math.sin(eased * Math.PI);
    await page.mouse.move(
      from.x + (to.x - from.x) * eased - direction.y * arc,
      from.y + (to.y - from.y) * eased + direction.x * arc,
    );
    await page.waitForTimeout(14 + (i % 4) * 5);
  }
  await page.waitForTimeout(80);
  await page.mouse.up();
}

async function solveSlider(page: Page, picture: Picture, answer: StoredAnswer): Promise<void> {
  const piece = widget(page).locator('[data-testid="slider-handle"]');
  await expect(piece).toBeVisible();
  const box = await piece.boundingBox();
  const stage = await widget(page).locator('[data-testid="puzzle-slider"] .stage').boundingBox();
  if (box === null || stage === null || answer.start === undefined) throw new Error('no slider');
  const scale = stage.width / picture.width;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const to = {
    x: from.x + ((answer.x ?? 0) - answer.start.x) * scale,
    y: from.y + ((answer.y ?? 0) - answer.start.y) * scale,
  };
  await dragLikeAPerson(page, from, to);
}

async function tapOdd(page: Page, picture: Picture, answer: StoredAnswer): Promise<void> {
  const stage = widget(page).locator('[data-testid="icons-stage"]');
  await expect(stage).toBeVisible();
  const box = await stage.boundingBox();
  if (box === null || answer.target === undefined) throw new Error('no odd puzzle');
  const scale = box.width / picture.width;
  const x = box.x + answer.target.x * scale;
  const y = box.y + answer.target.y * scale;
  await page.mouse.move(x - 60, y - 40);
  await page.mouse.move(x, y, { steps: 12 });
  await page.waitForTimeout(150);
  await page.mouse.down();
  await page.mouse.up();
}

async function solveRotate(page: Page, answer: StoredAnswer): Promise<void> {
  const disc = widget(page).locator('[data-testid="rotate-disc"]');
  await expect(disc).toBeVisible();
  // The picture is upright again when shownAngle + turn is 360 degrees; keys turn 15 (Shift) or 5.
  const needed = (360 - (answer.shownAngle ?? 0) + 360) % 360;
  const big = Math.floor(needed / 15);
  const small = Math.round((needed - big * 15) / 5);
  // The server wants a key trace of a person: at least 300 ms in total and distinct times.
  const gap = Math.max(70, Math.ceil(450 / Math.max(1, big + small)));
  await disc.focus();
  for (let i = 0; i < big; i += 1) {
    await page.keyboard.press('Shift+ArrowRight');
    await page.waitForTimeout(gap);
  }
  for (let i = 0; i < small; i += 1) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(gap);
  }
}

// The first request of each PHP worker compiles the library (seconds on a cold start, and a puzzle
// request that slow would make the element report a network error): warm every worker and every
// type used below before the tests, with generous timeouts.
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  const types = ['slider', 'odd', 'rotate'];
  await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      request.post('/kelid/challenge', {
        data: { action: 'contact' },
        headers: { Cookie: `kelid-e2e-type=${types[i % types.length]}` },
        timeout: 200_000,
      }),
    ),
  );
});

/** Waiting for the server's answer to the solution can take a moment on a slow machine. */
const RESULT_TIMEOUT = { timeout: 20_000 };

async function confirm(page: Page): Promise<void> {
  // minSolveMs: an answer sooner than 800 ms after issue is refused as a script.
  await page.waitForTimeout(900);
  const button = widget(page).locator('[data-testid="kelid-confirm"]');
  await expect(button).toBeEnabled();
  await button.click();
}

for (const type of ['slider', 'odd', 'rotate'] as const) {
  test(`solves a ${type} puzzle with the real element and the PHP server accepts it`, async ({
    page,
  }) => {
    const picture = await openWith(page, type);
    const answer = await storedAnswer(page, picture.id);
    expect(answer.kind).toBe(type);

    if (type === 'slider') await solveSlider(page, picture, answer);
    else if (type === 'odd') await tapOdd(page, picture, answer);
    else await solveRotate(page, answer);
    await confirm(page);

    await expect(page.locator('#contact-result')).toHaveText('{"ok":true}', RESULT_TIMEOUT);
    await expect(widget(page).locator('[data-testid="kelid-verified"]')).toHaveText(
      /Verified|تأیید شد/,
    );
  });
}

test('a wrong answer is refused as invalid, and a solution works only once', async ({ page }) => {
  const picture = await openWith(page, 'odd');
  const answer = await storedAnswer(page, picture.id);

  // Tap the far corner of the picture, away from the one shape that differs.
  const stage = widget(page).locator('[data-testid="icons-stage"]');
  const box = await stage.boundingBox();
  if (box === null || answer.target === undefined) throw new Error('no odd puzzle');
  const scale = box.width / picture.width;
  const wrongX = answer.target.x < picture.width / 2 ? picture.width - 6 : 6;
  const wrongY = answer.target.y < picture.height / 2 ? picture.height - 6 : 6;
  await page.mouse.move(box.x + wrongX * scale - 40, box.y + wrongY * scale);
  await page.mouse.move(box.x + wrongX * scale, box.y + wrongY * scale, { steps: 10 });
  await page.waitForTimeout(150);
  await page.mouse.down();
  await page.mouse.up();
  await confirm(page);
  await expect(page.locator('#contact-result')).toContainText('"reason":"invalid"', RESULT_TIMEOUT);

  // The page asked the element for a fresh puzzle; wait for it, then switch to a rotate puzzle
  // ("another puzzle") and replay the accepted solution by hand once it is used.
  await page.waitForFunction(
    ([selector, id]) => {
      const challenge = (
        document.querySelector(selector as string) as { challenge?: { id: string } }
      ).challenge;
      return challenge !== undefined && challenge.id !== id;
    },
    [CAPTCHA, picture.id] as const,
  );
  await page.context().addCookies([{ name: 'kelid-e2e-type', value: 'rotate', url: PAGE_ORIGIN }]);
  await page.evaluate(
    (selector) =>
      (document.querySelector(selector) as unknown as { refresh(): Promise<void> }).refresh(),
    CAPTCHA,
  );
  const next = await rotatePicture(page);
  // Keep what the element will send, to replay it after it was accepted.
  await page.evaluate((selector) => {
    const element = document.querySelector(selector) as HTMLElement & { signals?: unknown };
    element.addEventListener('kelid-solved', (event) => {
      (window as unknown as Record<string, unknown>).sent = {
        kelid: (event as CustomEvent).detail,
        kelidSignals: element.signals,
      };
    });
  }, CAPTCHA);
  await solveRotate(page, await storedAnswer(page, next.id));
  await confirm(page);
  await expect(page.locator('#contact-result')).toHaveText('{"ok":true}', RESULT_TIMEOUT);

  const sent = await page.evaluate(() => (window as unknown as Record<string, unknown>).sent);
  expect(sent).toBeTruthy();
  const replay = await page.request.post('/contact', { data: sent as object });
  expect(replay.status()).toBe(403);
  const body = (await replay.json()) as { reason?: string };
  // Consumed by the first check: gone, never judged again.
  expect(body.reason).toBe('expired');
});

test('the gate answers challenge_required before work and validates the challenge request', async ({
  request,
}) => {
  const guarded = await request.post('/send-sms', { data: {} });
  expect(guarded.status()).toBe(403);
  expect(await guarded.json()).toEqual({
    error: 'challenge_required',
    level: 'captcha',
    action: 'send-sms',
  });

  const bad = await request.post('/kelid/challenge', { data: { action: 'not-allowed' } });
  expect(bad.status()).toBe(400);
  const noAction = await request.post('/kelid/challenge', { data: {} });
  expect(noAction.status()).toBe(400);
});
