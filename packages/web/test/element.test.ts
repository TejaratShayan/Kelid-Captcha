// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createGate,
  createKelid,
  createRisk,
  handleChallengeRequest,
  memoryStore,
} from '../../kelid/src/index.js';
import { knownPuzzle, SECRET } from '../../kelid/test/support.js';
import { KelidCaptchaElement, registerLocale, supportedLocales } from '../src/index.js';
import { registerAllLocales } from '../src/locales/index.js';
import { STYLES } from '../src/styles.js';
import type { KelidSolution } from '../src/index.js';

type Type =
  | 'slider'
  | 'rotate'
  | 'icons'
  | 'swap'
  | 'pair'
  | 'shadow'
  | 'ring'
  | 'gobang'
  | 'odd'
  | 'scale'
  | 'keypath';

/** A real Kelid server behind a fake `fetch`; time is real but puzzles are the known ones. */
function server(
  options: { delay?: (call: number) => number; ttl?: number; accessible?: boolean } = {},
) {
  const store = memoryStore();
  const kelid = createKelid({
    secret: SECRET,
    store,
    puzzleSource: knownPuzzle,
    pow: { difficulty: 100 },
    minSolveMs: 0,
    ttlSeconds: options.ttl ?? 120,
    ...(options.accessible === true && { accessible: true }),
  });
  const forced: { type?: Type } = {};
  let calls = 0;
  const requests: unknown[] = [];
  const doFetch = (async (_url: string, init: { body: string; signal: AbortSignal }) => {
    const call = (calls += 1);
    const body = JSON.parse(init.body) as Record<string, unknown>;
    requests.push(body);
    const delay = options.delay?.(call) ?? 0;
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    if (init.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const result = await handleChallengeRequest(
      {
        challenge: (r: Parameters<typeof kelid.challenge>[0]) =>
          kelid.challenge({ ...r, ...(forced.type !== undefined && { type: forced.type }) }),
      } as never as typeof kelid,
      body,
      { ip: '1.1.1.1' },
    );
    return {
      ok: result.status === 200,
      status: result.status,
      headers: { get: (name: string) => result.headers[name] ?? null },
      json: async () => result.body,
    };
  }) as unknown as typeof fetch;
  return { kelid, store, doFetch, forced, requests, calls: () => calls };
}

async function mount(srv: ReturnType<typeof server>, attributes: Record<string, string> = {}) {
  const element = document.createElement('kelid-captcha') as KelidCaptchaElement;
  element.fetch = srv.doFetch;
  element.setAttribute('endpoint', '/kelid/challenge');
  element.setAttribute('action', 'login');
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  document.body.append(element);
  return element;
}

const shadow = (element: Element) => element.shadowRoot as ShadowRoot;
const q = (element: Element, selector: string) =>
  shadow(element).querySelector(selector) as HTMLElement | null;
const settle = async (check: () => boolean, timeout = 3000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};
const key = (target: Element, name: string, time: number, options: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  Object.defineProperty(event, 'timeStamp', { value: time });
  target.dispatchEvent(event);
};

beforeEach(() => {
  document.body.replaceChildren();
});
afterEach(() => {
  document.body.replaceChildren();
});

describe('<kelid-captcha>', () => {
  it('is registered once and renders a shadow root', () => {
    expect(customElements.get('kelid-captcha')).toBe(KelidCaptchaElement);
    const element = document.createElement('kelid-captcha');
    expect(element.shadowRoot).not.toBeNull();
  });

  it.each([
    ['slider', 'puzzle-slider', 'slider-handle'],
    ['rotate', 'puzzle-rotate', 'rotate-disc'],
    ['icons', 'puzzle-icons', 'icons-stage'],
    ['swap', 'puzzle-swap', 'link-stage'],
    ['pair', 'puzzle-pair', 'link-stage'],
    ['shadow', 'puzzle-shadow', 'link-stage'],
  ] as const)(
    'renders the %s puzzle with its accessible control and instruction',
    async (type, root, control) => {
      const srv = server();
      srv.forced.type = type;
      const element = await mount(srv);
      await settle(() => q(element, `[data-testid="${root}"]`) !== null);
      expect(q(element, `[data-testid="${control}"]`)).not.toBeNull();
      expect(q(element, '[data-testid="kelid-instruction"]')?.textContent).toMatch(/\w/);
      expect(q(element, 'img')?.getAttribute('alt')).toBe('Security check puzzle picture');
      expect((q(element, '[data-testid="kelid-confirm"]') as HTMLButtonElement).disabled).toBe(
        true,
      );
      expect(srv.requests[0]).toMatchObject({ action: 'login', level: 'captcha' });
    },
  );

  it('solves the rotate puzzle with the keyboard, sends proof of work, and emits kelid-solved', async () => {
    const srv = server();
    srv.forced.type = 'rotate';
    const element = await mount(srv);
    await settle(() => q(element, '[data-testid="rotate-disc"]') !== null);
    const disc = q(element, '[data-testid="rotate-disc"]') as HTMLElement;
    const solved = new Promise<KelidSolution>((resolve) =>
      element.addEventListener('kelid-solved', (event) =>
        resolve((event as CustomEvent<KelidSolution>).detail),
      ),
    );
    // 17 steps of 15 degrees = 255, within 10 of the 260 the known puzzle needs.
    for (let i = 0; i < 17; i += 1) key(disc, 'ArrowRight', 1000 + i * 60, { shiftKey: true });
    const confirm = q(element, '[data-testid="kelid-confirm"]') as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    confirm.click();
    const solution = await solved;
    expect(solution).toMatchObject({ type: 'rotate', angle: 255, input: 'keyboard' });
    expect(solution.trace?.length).toBe(17);
    expect(element.solution).toEqual(solution);
    // Until the server accepted the answer the widget must not claim it was verified.
    const status = q(element, '[data-testid="kelid-verified"]');
    expect(status?.hidden).toBe(false);
    expect(status?.textContent).toBe('Answer sent, waiting for the check');
    element.confirm();
    expect(status?.textContent).toBe('✓ Verified');

    // The server accepts exactly this payload.
    const verdict = await srv.kelid.verify(solution, {
      action: 'login',
      bindTo: `dev:${element.signals.deviceId}`,
    });
    expect(verdict.ok).toBe(true);
  });

  it('solves a link puzzle by two taps with the keyboard (cursor, Enter) and the answer is complete only after both', async () => {
    const srv = server();
    srv.forced.type = 'pair';
    const element = await mount(srv);
    await settle(() => q(element, '[data-testid="link-stage"]') !== null);
    const stage = q(element, '[data-testid="link-stage"]') as HTMLElement;
    const confirm = q(element, '[data-testid="kelid-confirm"]') as HTMLButtonElement;
    key(stage, 'Enter', 100);
    expect(confirm.disabled).toBe(true);
    expect(q(element, '[data-testid="link-progress"]')?.textContent).toContain('1 of 2');
    key(stage, 'ArrowRight', 500, { shiftKey: true });
    key(stage, 'Enter', 900);
    expect(confirm.disabled).toBe(false);
    // Backspace undoes the last choice.
    key(stage, 'Backspace', 1300);
    expect(confirm.disabled).toBe(true);
    (q(element, '[data-testid="link-reset"]') as HTMLButtonElement).click();
    expect(q(element, '[data-testid="link-progress"]')?.textContent).toContain('0 of 2');
  });

  it('icons: taps are collected in order and Enter at the cursor adds one', async () => {
    const srv = server();
    srv.forced.type = 'icons';
    const element = await mount(srv);
    await settle(() => q(element, '[data-testid="icons-stage"]') !== null);
    const stage = q(element, '[data-testid="icons-stage"]') as HTMLElement;
    for (let i = 0; i < 3; i += 1) {
      key(stage, 'ArrowRight', 100 + i * 400, { shiftKey: true });
      key(stage, 'Enter', 300 + i * 400);
    }
    expect((q(element, '[data-testid="kelid-confirm"]') as HTMLButtonElement).disabled).toBe(false);
    expect(q(element, '[data-testid="icons-progress"]')?.textContent).toContain('3 of 3');
  });

  it('slider: arrow keys move the piece in both axes and are announced', async () => {
    const srv = server();
    srv.forced.type = 'slider';
    const element = await mount(srv);
    await settle(() => q(element, '[data-testid="slider-handle"]') !== null);
    const piece = q(element, '[data-testid="slider-handle"]') as HTMLElement;
    const before = piece.getAttribute('aria-description');
    key(piece, 'ArrowRight', 100);
    key(piece, 'ArrowUp', 160, { shiftKey: true });
    expect(piece.getAttribute('aria-description')).not.toBe(before);
    expect(piece.getAttribute('aria-roledescription')).toBe('draggable piece');
    expect((q(element, '[data-testid="kelid-confirm"]') as HTMLButtonElement).disabled).toBe(false);
  });

  it('"Another puzzle" asks for a different type, and shows no stale note', async () => {
    const srv = server();
    srv.forced.type = 'rotate';
    const element = await mount(srv);
    await settle(() => q(element, '[data-testid="puzzle-rotate"]') !== null);
    (q(element, '[data-testid="kelid-refresh"]') as HTMLButtonElement).click();
    await settle(() => srv.calls() === 2);
    expect(srv.requests[1]).toMatchObject({ avoid: 'rotate' });
  });

  it('reset(reason) shows the matching note and loads a fresh puzzle', async () => {
    const srv = server();
    const element = await mount(srv);
    await settle(() => element.challenge !== undefined);
    await element.reset('invalid');
    expect(q(element, '[data-testid="kelid-note"]')?.hidden).toBe(false);
    expect(q(element, '[data-testid="kelid-note"]')?.textContent).toContain('not right');
    await element.reset('expired');
    expect(q(element, '[data-testid="kelid-note"]')?.textContent).toContain('timed out');
    await element.reset();
    expect(q(element, '[data-testid="kelid-note"]')?.hidden).toBe(true);
  });

  it('ignores a late response of an older request (no stale overwrite)', async () => {
    const srv = server({ delay: (call) => (call === 1 ? 120 : 0) });
    const element = await mount(srv, { manual: '' });
    const first = element.load();
    const second = element.reset();
    await Promise.all([first, second]);
    await settle(() => element.challenge !== undefined);
    await new Promise((resolve) => setTimeout(resolve, 200));
    // Two requests were made; the surviving puzzle is the second one.
    expect(srv.calls()).toBe(2);
    expect(element.challenge?.id).toBeDefined();
    const stored = await srv.store.get(`challenge:${element.challenge?.id}`);
    expect(stored).not.toBeNull();
  });

  it('cancels its work when removed from the page', async () => {
    const srv = server({ delay: () => 80 });
    const element = await mount(srv);
    element.remove();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(element.challenge).toBeUndefined();
    expect(shadow(element).querySelector('img')).toBeNull();
  });

  it('refreshes by itself when the puzzle runs out of time, with the note and kelid-expired', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const srv = server({ ttl: 10 });
      srv.forced.type = 'rotate';
      const element = await mount(srv);
      await vi.advanceTimersByTimeAsync(10);
      expect(element.challenge).toBeDefined();
      const expired = vi.fn();
      element.addEventListener('kelid-expired', expired);
      const firstId = element.challenge?.id;
      // ttl 10 s, refreshed 5 s early.
      await vi.advanceTimersByTimeAsync(5200);
      expect(expired).toHaveBeenCalledTimes(1);
      expect(element.challenge?.id).not.toBe(firstId);
      expect(q(element, '[data-testid="kelid-note"]')?.textContent).toContain('timed out');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports network failures and rate limits through kelid-error, and can retry', async () => {
    const down = (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    const element = document.createElement('kelid-captcha') as KelidCaptchaElement;
    element.fetch = down;
    const errors: { code: string }[] = [];
    element.addEventListener('kelid-error', (event) =>
      errors.push((event as CustomEvent<{ code: string }>).detail),
    );
    document.body.append(element);
    await settle(() => errors.length === 1);
    expect(errors[0]?.code).toBe('network');
    expect(q(element, '[data-testid="kelid-error"]')?.hidden).toBe(false);

    const limited = (async () => ({
      ok: false,
      status: 429,
      headers: { get: () => '17' },
      json: async () => ({}),
    })) as unknown as typeof fetch;
    element.fetch = limited;
    (q(element, '[data-testid="kelid-refresh"]') as HTMLButtonElement).click();
    await settle(() => errors.length === 2);
    expect(errors[1]).toMatchObject({ code: 'rate-limited', retryAfterSeconds: 17 });
    expect(q(element, '[data-testid="kelid-error"]')?.textContent).toContain('17');
  });

  it('keeps hint and progress texts in the locale direction (only the picture is ltr)', async () => {
    const forcedLtr = [...STYLES.matchAll(/([^{}]+)\{[^}]*direction:\s*ltr/g)].map((m) => m[1]);
    for (const selector of forcedLtr)
      expect(selector).not.toMatch(/\.(puzzle|hint|progress|row)\s*$/);
    for (const type of ['icons', 'swap', 'pair', 'shadow'] as const) {
      const srv = server();
      srv.forced.type = type;
      const element = await mount(srv, { locale: 'fa' });
      await settle(() => element.challenge !== undefined);
      const texts = Array.from(element.shadowRoot?.querySelectorAll('.hint, .progress') ?? []);
      expect(texts.length).toBeGreaterThan(0);
      for (const node of texts) {
        expect(node.closest('[dir]')?.getAttribute('dir')).toBe('rtl');
      }
    }
  });

  it('supports fa (RTL) and en, custom messages, theme attribute and a hidden form field', async () => {
    const srv = server();
    srv.forced.type = 'rotate';
    const element = await mount(srv, { locale: 'fa', theme: 'dark', field: 'kelid' });
    await settle(() => element.challenge !== undefined);
    const root = q(element, '.root') as HTMLElement;
    expect(root.getAttribute('dir')).toBe('rtl');
    expect(q(element, '.title')?.textContent).toBe('تأیید امنیتی');
    expect(element.getAttribute('theme')).toBe('dark');
    element.setAttribute('locale', 'en');
    expect(root.getAttribute('dir')).toBe('ltr');
    expect(q(element, '.title')?.textContent).toBe('Security check');
    element.messages = { title: 'Are you human?', rotate: { left: 'Left' } };
    expect(q(element, '.title')?.textContent).toBe('Are you human?');
    expect(q(element, '[data-testid="rotate-left"]')?.textContent).toContain('Left');
    expect(q(element, '[data-testid="rotate-right"]')?.textContent).toContain('Turn right');
    // The field mirrors the solution once solved.
    const field = element.querySelector('input[type="hidden"]') as HTMLInputElement;
    expect(field.name).toBe('kelid');
    expect(field.value).toBe('');
  });

  it('a pow-level challenge is solved without interaction', async () => {
    const store = memoryStore();
    const kelid = createKelid({
      secret: SECRET,
      store,
      puzzleSource: knownPuzzle,
      pow: { difficulty: 100 },
    });
    const gate = createGate({ kelid, risk: createRisk({ store }), store });
    const doFetch = (async (_u: string, init: { body: string }) => {
      const result = await handleChallengeRequest(gate, JSON.parse(init.body), { ip: '3.3.3.3' });
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => result.body };
    }) as unknown as typeof fetch;
    const element = document.createElement('kelid-captcha') as KelidCaptchaElement;
    element.fetch = doFetch;
    element.setAttribute('level', 'pow');
    element.setAttribute('action', 'login');
    const solved = new Promise<KelidSolution>((resolve) =>
      element.addEventListener('kelid-solved', (event) =>
        resolve((event as CustomEvent<KelidSolution>).detail),
      ),
    );
    document.body.append(element);
    const solution = await solved;
    expect(solution.type).toBeUndefined();
    expect(solution.powNumber).toBeGreaterThanOrEqual(0);
  });

  it('changing theme keeps the user progress intact without remounting the puzzle', async () => {
    const srv = server();
    srv.forced.type = 'rotate';
    const element = await mount(srv, { theme: 'light' });
    await settle(() => q(element, '[data-testid="rotate-disc"]') !== null);
    const disc = q(element, '[data-testid="rotate-disc"]') as HTMLElement;
    for (let i = 0; i < 4; i += 1) key(disc, 'ArrowRight', 1000 + i * 100, { shiftKey: true });
    const confirm = q(element, '[data-testid="kelid-confirm"]') as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    element.setAttribute('theme', 'dark');
    expect(confirm.disabled).toBe(false);
    expect(q(element, '[data-testid="rotate-disc"]')).toBe(disc);
  });

  it('rotate keeps mode and timestamps valid when switching between pointer and buttons', async () => {
    const srv = server();
    srv.forced.type = 'rotate';
    const element = await mount(srv);
    await settle(() => q(element, '[data-testid="rotate-disc"]') !== null);
    const disc = q(element, '[data-testid="rotate-disc"]') as HTMLElement;
    const right = q(element, '[data-testid="rotate-right"]') as HTMLButtonElement;
    // Start with a pointerdown on the disc, then switch to button clicks with equal timestamps.
    disc.dispatchEvent(new PointerEvent('pointerdown', { clientX: 50, clientY: 50, pointerId: 1 }));
    disc.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 50, pointerId: 1 }));
    const solved = new Promise<KelidSolution>((resolve) =>
      element.addEventListener('kelid-solved', (event) =>
        resolve((event as CustomEvent<KelidSolution>).detail),
      ),
    );
    for (let i = 0; i < 17; i += 1) {
      const click = new MouseEvent('click', { bubbles: true });
      Object.defineProperty(click, 'timeStamp', { value: 1000 + (i < 2 ? 0 : i * 50) });
      right.dispatchEvent(click);
    }
    (q(element, '[data-testid="kelid-confirm"]') as HTMLButtonElement).click();
    const solution = await solved;
    expect(solution.input).toBe('keyboard');
    expect(solution.trace?.length).toBe(17);
    const verdict = await srv.kelid.verify(solution, {
      action: 'login',
      bindTo: `dev:${element.signals.deviceId}`,
    });
    expect(verdict.ok).toBe(true);
  });

  it('keeps core locales lean (en, fa) and supports all 9 locales via @tejaratshayan/kelid-web/locales + registerLocale', async () => {
    expect(supportedLocales()).toEqual(['en', 'fa']);
    registerAllLocales();
    const srv = server();
    srv.forced.type = 'rotate';
    const element = await mount(srv, { locale: 'ar' });
    await settle(() => element.challenge !== undefined);
    const root = q(element, '.root') as HTMLElement;
    expect(supportedLocales()).toEqual(
      expect.arrayContaining(['en', 'fa', 'ar', 'tr', 'de', 'fr', 'es', 'ru', 'zh']),
    );
    const expected: Record<string, [string, 'ltr' | 'rtl']> = {
      fa: ['تأیید امنیتی', 'rtl'],
      ar: ['تحقق أمني', 'rtl'],
      tr: ['Güvenlik doğrulaması', 'ltr'],
      de: ['Sicherheitsprüfung', 'ltr'],
      fr: ['Vérification de sécurité', 'ltr'],
      es: ['Verificación de seguridad', 'ltr'],
      ru: ['Проверка безопасности', 'ltr'],
      zh: ['安全验证', 'ltr'],
    };
    for (const [code, [title, dir]] of Object.entries(expected)) {
      element.setAttribute('locale', code);
      expect(root.getAttribute('dir')).toBe(dir);
      expect(q(element, '.title')?.textContent).toBe(title);
    }

    registerLocale('ja', { title: 'セキュリティチェック', confirm: '確認' }, 'ltr');
    element.setAttribute('locale', 'ja');
    expect(root.getAttribute('dir')).toBe('ltr');
    expect(q(element, '.title')?.textContent).toBe('セキュリティチェック');
    expect(q(element, '[data-testid="kelid-confirm"]')?.textContent).toBe('確認');
    expect(supportedLocales()).toContain('ja');

    registerLocale('ku', { title: 'پشکنینی ئاسایش' }, 'rtl');
    element.setAttribute('locale', 'ku');
    expect(root.getAttribute('dir')).toBe('rtl');
    expect(q(element, '.title')?.textContent).toBe('پشکنینی ئاسایش');
  });

  it('supports opt-in accessible non-visual challenge via the accessible attribute', async () => {
    const srv = server({ accessible: true });
    srv.forced.type = 'rotate';
    const element = await mount(srv, { accessible: '' });
    await settle(() => q(element, '[data-testid="puzzle-rotate"]') !== null);

    const toggle = q(element, '[data-testid="kelid-accessible-toggle"]') as HTMLButtonElement;
    expect(toggle.hidden).toBe(false);
    toggle.click();
    await settle(() => q(element, '[data-testid="puzzle-accessible"]') !== null);

    expect(element.challenge?.accessible).toBe(true);
    // The prompt is English and kept left to right, also inside a right-to-left widget.
    const prompt = q(element, '[data-testid="accessible-prompt"]') as HTMLElement;
    expect(prompt.getAttribute('lang')).toBe('en');
    expect(prompt.getAttribute('dir')).toBe('ltr');
    const stored = JSON.parse(
      (await srv.store.get(`challenge:${element.challenge?.id}`)) ?? '{}',
    ) as { puzzle: { expected: string } };
    const input = q(element, '[data-testid="accessible-input"]') as HTMLInputElement;
    const solved = new Promise<KelidSolution>((resolve) =>
      element.addEventListener('kelid-solved', (event) =>
        resolve((event as CustomEvent<KelidSolution>).detail),
      ),
    );
    input.value = stored.puzzle.expected;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    (q(element, '[data-testid="kelid-confirm"]') as HTMLButtonElement).click();

    const solution = await solved;
    expect(solution.text).toBe(stored.puzzle.expected);
    const verdict = await srv.kelid.verify(solution, {
      action: 'login',
      bindTo: `dev:${element.signals.deviceId}`,
    });
    expect(verdict.ok).toBe(true);
  });

  it('goes back to the visual puzzle when the accessible challenge cannot be loaded', async () => {
    // The server has the accessible mode disabled, so the request is refused with 400.
    const srv = server();
    srv.forced.type = 'rotate';
    const element = await mount(srv, { accessible: '' });
    await settle(() => q(element, '[data-testid="puzzle-rotate"]') !== null);
    const toggle = q(element, '[data-testid="kelid-accessible-toggle"]') as HTMLButtonElement;
    toggle.click();
    await settle(() => q(element, '[data-testid="kelid-error"]')?.hasAttribute('hidden') === false);

    // The error is announced (role alert) and the mode is the one the user came from.
    const error = q(element, '[data-testid="kelid-error"]') as HTMLElement;
    expect(error.getAttribute('role')).toBe('alert');
    expect(error.textContent).not.toBe('');
    expect(toggle.textContent).toBe(element.messages.accessible.toggle);

    // Retry asks for a visual puzzle again and gets one.
    const before = srv.requests.length;
    (q(element, '[data-testid="kelid-refresh"]') as HTMLButtonElement).click();
    await settle(() => q(element, '[data-testid="puzzle-rotate"]') !== null);
    expect(
      srv.requests
        .slice(before)
        .some((body) => (body as { accessible?: boolean }).accessible === true),
    ).toBe(false);
    expect(element.challenge?.accessible).not.toBe(true);
  });

  it('mounts and solves the new ring and scale puzzle views end-to-end', async () => {
    // 1. Ring puzzle (shownAngle = 120 -> 16 clicks of +15° = 240° -> 120 + 240 = 360°).
    const srv = server();
    srv.forced.type = 'ring';
    const ringEl = await mount(srv);
    await settle(() => q(ringEl, '[data-testid="puzzle-ring"]') !== null);
    const rightBtn = q(ringEl, '[data-testid="ring-right"]') as HTMLButtonElement;
    const ringSolved = new Promise<KelidSolution>((resolve) =>
      ringEl.addEventListener('kelid-solved', (event) =>
        resolve((event as CustomEvent<KelidSolution>).detail),
      ),
    );
    for (let i = 0; i < 16; i += 1) {
      const click = new MouseEvent('click', { bubbles: true });
      Object.defineProperty(click, 'timeStamp', { value: 1000 + i * 40 });
      rightBtn.dispatchEvent(click);
    }
    (q(ringEl, '[data-testid="kelid-confirm"]') as HTMLButtonElement).click();
    const ringSolution = await ringSolved;
    expect(ringSolution.type).toBe('ring');
    const ringVerdict = await srv.kelid.verify(ringSolution, {
      action: 'login',
      bindTo: `dev:${ringEl.signals.deviceId}`,
    });
    expect(ringVerdict.ok).toBe(true);
    ringEl.remove();

    // 2. Scale puzzle (targetScale = 1.3 -> 5 clicks of +0.06 = 1.30).
    srv.forced.type = 'scale';
    const scaleEl = await mount(srv);
    await settle(() => q(scaleEl, '[data-testid="puzzle-scale"]') !== null);
    const biggerBtn = q(scaleEl, '[data-testid="scale-bigger"]') as HTMLButtonElement;
    const scaleSolved = new Promise<KelidSolution>((resolve) =>
      scaleEl.addEventListener('kelid-solved', (event) =>
        resolve((event as CustomEvent<KelidSolution>).detail),
      ),
    );
    for (let i = 0; i < 5; i += 1) {
      const click = new MouseEvent('click', { bubbles: true });
      Object.defineProperty(click, 'timeStamp', { value: 2000 + i * 90 });
      biggerBtn.dispatchEvent(click);
    }
    (q(scaleEl, '[data-testid="kelid-confirm"]') as HTMLButtonElement).click();
    const scaleSolution = await scaleSolved;
    expect(scaleSolution.type).toBe('scale');
    expect(scaleSolution.scale).toBeCloseTo(1.3, 2);
    const scaleVerdict = await srv.kelid.verify(scaleSolution, {
      action: 'login',
      bindTo: `dev:${scaleEl.signals.deviceId}`,
    });
    expect(scaleVerdict.ok).toBe(true);
  });
});
