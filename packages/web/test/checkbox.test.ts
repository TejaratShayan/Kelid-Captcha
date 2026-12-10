// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKelid, handleChallengeRequest, memoryStore } from '../../kelid/src/index.js';
import { knownPuzzle, SECRET } from '../../kelid/test/support.js';
import { humanDrag } from '../../kelid/test/trace-fixtures.js';
import { parseChallenge } from '../src/client.js';
import { MESSAGES, type KelidCaptchaElement } from '../src/index.js';
import { EXTRA_LOCALES, registerAllLocales } from '../src/locales/index.js';
import type { KelidSolution } from '../src/index.js';

/** A real Kelid server (checkbox on) behind a fake `fetch`. */
function server(options: { downgrade?: boolean } = {}) {
  const kelid = createKelid({
    secret: SECRET,
    store: memoryStore(),
    puzzleSource: knownPuzzle,
    pow: { difficulty: 100 },
    minSolveMs: 0,
    checkbox: { minElapsedMs: 0 },
  });
  const requests: Record<string, unknown>[] = [];
  const doFetch = (async (_url: string, init: { body: string; signal: AbortSignal }) => {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    requests.push(body);
    // A server that has had enough of doubtful boxes answers a puzzle instead.
    const asked = options.downgrade === true && body.level === 'checkbox' ? 'captcha' : body.level;
    const result = await handleChallengeRequest(
      kelid,
      { ...body, level: asked },
      { ip: '1.1.1.1' },
    );
    return {
      ok: result.status === 200,
      status: result.status,
      headers: { get: (name: string) => result.headers[name] ?? null },
      json: async () => result.body,
    };
  }) as unknown as typeof fetch;
  return { kelid, doFetch, requests };
}

async function mount(srv: ReturnType<typeof server>, attributes: Record<string, string> = {}) {
  const element = document.createElement('kelid-captcha') as KelidCaptchaElement;
  element.fetch = srv.doFetch;
  element.setAttribute('endpoint', '/kelid/challenge');
  element.setAttribute('action', 'login');
  element.setAttribute('level', 'checkbox');
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  document.body.append(element);
  return element;
}

const q = (element: Element, selector: string) =>
  element.shadowRoot?.querySelector(selector) as HTMLElement | null;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = async (check: () => boolean, timeout = 3000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error('timed out waiting');
    await sleep(5);
  }
};
const control = (element: Element) => q(element, '[data-testid="checkbox-control"]') as HTMLElement;
const solvedOnce = (element: Element) =>
  new Promise<KelidSolution>((resolve) =>
    element.addEventListener('kelid-solved', (event) =>
      resolve((event as CustomEvent<KelidSolution>).detail),
    ),
  );
const key = (target: Element, name: string, options: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  target.dispatchEvent(event);
  return event;
};
const withTime = <T extends Event>(event: T, time: number): T => {
  Object.defineProperty(event, 'timeStamp', { value: time });
  return event;
};

beforeEach(() => {
  document.body.replaceChildren();
});
afterEach(() => {
  document.body.replaceChildren();
});

describe('<kelid-captcha level="checkbox">', () => {
  it('renders one focusable, labelled checkbox with a live status and asks for the checkbox level', async () => {
    const srv = server();
    const element = await mount(srv);
    await settle(() => control(element) !== null);
    const box = control(element);
    expect(box.getAttribute('role')).toBe('checkbox');
    expect(box.getAttribute('aria-checked')).toBe('false');
    expect(box.getAttribute('tabindex')).toBe('0');
    const label = element.shadowRoot?.getElementById(box.getAttribute('aria-labelledby') ?? '');
    expect(label?.textContent).toBe("I'm not a robot");
    expect(q(element, '[data-testid="checkbox-status"]')?.getAttribute('aria-live')).toBe('polite');
    // A compact control: no heading, no confirm button, no "another puzzle".
    expect(q(element, '.title')?.hidden).toBe(true);
    expect((q(element, '[data-testid="kelid-confirm"]') as HTMLElement).hidden).toBe(true);
    expect((q(element, '[data-testid="kelid-refresh"]') as HTMLElement).hidden).toBe(true);
    expect(srv.requests[0]).toMatchObject({ action: 'login', level: 'checkbox' });
    expect(element.challenge?.level).toBe('checkbox');
  });

  it('shows the proof-of-work progress as a ring and a visual-only percentage', async () => {
    const element = await mount(server());
    await settle(() => control(element) !== null);
    const percent = q(element, '[data-testid="checkbox-progress"]') as HTMLElement;
    // Visual only: a live region reading out every percent would drown the status.
    expect(percent.getAttribute('aria-hidden')).toBe('true');
    // The small test difficulty finishes at once: the ring and percentage are gone.
    await settle(() => !control(element).hasAttribute('data-working'));
    expect(percent.textContent).toBe('');
  });

  it('formats the percentage in the widget language and hides it once done', async () => {
    const { createCheckbox } = await import('../src/puzzles/checkbox.js');
    const { resolveMessages } = await import('../src/i18n.js');
    // With reduced motion the ring shows the real progress at once (no sweep).
    const original = window.matchMedia;
    window.matchMedia = ((query: string) =>
      ({ matches: query.includes('reduce'), media: query }) as MediaQueryList) as typeof matchMedia;
    for (const [locale, expected] of [
      ['en', '42%'],
      ['fa', new Intl.NumberFormat('fa', { style: 'percent' }).format(0.42)],
    ] as const) {
      const view = createCheckbox({
        messages: resolveMessages(locale),
        locale,
        host: document.body,
        onActivate: () => undefined,
      });
      const percent = view.element.querySelector('[data-testid="checkbox-progress"]');
      view.setProgress?.(0.42);
      expect(percent?.textContent).toBe(expected);
      view.setProgress?.(1);
      expect(percent?.textContent).toBe('');
      view.destroy();
    }
    window.matchMedia = original;
  });

  it('sweeps the ring smoothly even when the proof of work ends at once', async () => {
    const { createCheckbox } = await import('../src/puzzles/checkbox.js');
    const { resolveMessages } = await import('../src/i18n.js');
    const view = createCheckbox({
      messages: resolveMessages('en'),
      locale: 'en',
      host: document.body,
      onActivate: () => undefined,
    });
    const percent = view.element.querySelector('[data-testid="checkbox-progress"]');
    view.setProgress?.(1);
    // Not 100% in one frame: it fills over a short moment, then disappears.
    await sleep(300);
    const midway = percent?.textContent ?? '';
    expect(midway).toMatch(/^\d+%$/);
    expect(Number.parseInt(midway, 10)).toBeLessThan(100);
    await sleep(900);
    expect(percent?.textContent).toBe('');
    view.destroy();
  });

  it('is localized in every built-in language, right to left where needed', async () => {
    registerAllLocales();
    const labels = [MESSAGES.en, MESSAGES.fa, ...Object.values(EXTRA_LOCALES)].map(
      (messages) => messages.checkbox.label,
    );
    expect(new Set(labels).size).toBe(labels.length);
    for (const messages of [MESSAGES.en, MESSAGES.fa, ...Object.values(EXTRA_LOCALES)]) {
      expect(messages.checkbox.verifying).not.toBe('');
      expect(messages.checkbox.puzzle).not.toBe('');
    }
    for (const [locale, text, dir] of [
      ['fa', 'من ربات نیستم', 'rtl'],
      ['ar', 'أنا لست روبوتاً', 'rtl'],
      ['de', 'Ich bin kein Roboter', 'ltr'],
    ] as const) {
      const element = await mount(server(), { locale });
      await settle(() => control(element) !== null);
      expect(q(element, '.cb-label')?.textContent).toBe(text);
      expect(q(element, '.root')?.getAttribute('dir')).toBe(dir);
      element.remove();
    }
  });

  it('activates with Space and Enter, emits the solution once and the server accepts it', async () => {
    const srv = server();
    const element = await mount(srv);
    await settle(() => control(element) !== null);
    const solved = solvedOnce(element);
    const first = key(control(element), ' ');
    expect(first.defaultPrevented).toBe(true);
    // A second activation of the same box does nothing.
    key(control(element), 'Enter');
    const solution = await solved;
    expect(solution).toMatchObject({ type: 'checkbox', input: 'keyboard' });
    expect(solution.box?.width).toBeGreaterThanOrEqual(8);
    expect(solution.click).toEqual({
      x: (solution.box?.width ?? 0) / 2,
      y: (solution.box?.height ?? 0) / 2,
    });
    expect(solution.trace).toBeUndefined();
    expect(solution.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(element.solution).toEqual(solution);

    expect(control(element).getAttribute('aria-checked')).toBe('true');
    // Still shows the loading spinner (data-pending, no SVG checkmark) until the server calls confirm().
    expect(control(element).hasAttribute('data-pending')).toBe(true);
    expect(control(element).hasAttribute('data-confirmed')).toBe(false);
    expect(q(element, '[data-testid="checkbox-check"]')).toBeNull();
    // Sent, not "Verified": only the server knows whether the answer passes.
    expect(q(element, '[data-testid="checkbox-status"]')?.textContent).toBe(
      'Answer sent, waiting for the check',
    );
    expect(q(element, '[data-testid="puzzle-checkbox"]')?.hidden).toBe(false);
    element.confirm();
    expect(control(element).hasAttribute('data-pending')).toBe(false);
    expect(control(element).hasAttribute('data-confirmed')).toBe(true);
    expect(q(element, '[data-testid="checkbox-check"]')).not.toBeNull();
    expect(q(element, '[data-testid="checkbox-status"]')?.textContent).toBe('Verified');

    const verdict = await srv.kelid.verify(solution, {
      action: 'login',
      bindTo: `dev:${element.signals.deviceId}`,
      required: 'checkbox',
    });
    expect(verdict.ok).toBe(true);
  });

  it('shows the checking state while the proof of work runs', async () => {
    const srv = server();
    const element = await mount(srv);
    await settle(() => control(element) !== null);
    const box = control(element);
    key(box, 'Enter');
    // Synchronously after the activation, before the proof of work resolved.
    expect(box.getAttribute('aria-busy')).toBe('true');
    expect(q(element, '[data-testid="checkbox-status"]')?.textContent).toBe('Verifying…');
    await solvedOnce(element);
    expect(box.getAttribute('aria-busy')).toBe('false');
  });

  it('records the pointer approach and the click, and a human-like one passes on the server', async () => {
    const srv = server();
    const element = await mount(srv);
    await settle(() => control(element) !== null);
    // happy-dom has no layout: give the box the size and place a real one has.
    control(element).getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 300, height: 56, right: 300, bottom: 56, x: 0, y: 0 }) as DOMRect;
    const solved = solvedOnce(element);
    const approach = humanDrag(4, 120, { seed: 77, y: 20, durationMs: 650 });
    for (const sample of approach) {
      element.dispatchEvent(
        withTime(
          new PointerEvent('pointermove', {
            clientX: sample.x,
            clientY: sample.y,
            pointerType: 'mouse',
            bubbles: true,
            composed: true,
          }),
          1000 + sample.t,
        ),
      );
    }
    // The elapsed time is measured by the widget: let it be longer than the approach.
    await sleep(750);
    const last = approach[approach.length - 1] as { t: number; x: number; y: number };
    control(element).dispatchEvent(
      withTime(
        new MouseEvent('click', { clientX: last.x, clientY: last.y, detail: 1, bubbles: true }),
        1000 + last.t,
      ),
    );
    const solution = await solved;
    expect(solution.input).toBe('pointer');
    expect(solution.elapsedMs).toBeGreaterThanOrEqual(750);
    // The samples are relative to the first one, in order, capped, and end on the click.
    const trace = solution.trace ?? [];
    expect(trace.length).toBeGreaterThanOrEqual(approach.length);
    expect(trace.length).toBeLessThanOrEqual(400);
    expect(trace[0]?.t).toBe(0);
    for (let i = 1; i < trace.length; i += 1) {
      expect(trace[i]?.t).toBeGreaterThanOrEqual(trace[i - 1]?.t ?? 0);
    }
    expect(trace.at(-1)).toMatchObject({ x: solution.click?.x, y: solution.click?.y });
    expect(solution.click?.x).toBeCloseTo(last.x, 0);

    const verdict = await srv.kelid.verify(solution, {
      action: 'login',
      bindTo: `dev:${element.signals.deviceId}`,
      required: 'checkbox',
    });
    expect(verdict.ok).toBe(true);
  });

  it('caps the recorded approach to the most recent moves', async () => {
    const element = await mount(server());
    await settle(() => control(element) !== null);
    const solved = solvedOnce(element);
    for (let i = 0; i < 1500; i += 1) {
      element.dispatchEvent(
        withTime(
          new PointerEvent('pointermove', {
            clientX: i % 90,
            clientY: 5,
            pointerType: 'mouse',
            bubbles: true,
            composed: true,
          }),
          100 + i,
        ),
      );
    }
    control(element).dispatchEvent(
      withTime(new MouseEvent('click', { detail: 1, bubbles: true }), 1700),
    );
    const trace = (await solved).trace ?? [];
    // At most 200 moves plus the click, and they are the latest ones (ending at t = 1599).
    expect(trace.length).toBeLessThanOrEqual(201);
    expect(trace.length).toBeGreaterThan(100);
  });

  it('records the approach outside the widget and keeps only the last 2 seconds', async () => {
    const element = await mount(server());
    await settle(() => control(element) !== null);
    const solved = solvedOnce(element);
    const move = (x: number, y: number, time: number) =>
      document.body.dispatchEvent(
        withTime(
          new PointerEvent('pointermove', {
            clientX: x,
            clientY: y,
            pointerType: 'mouse',
            bubbles: true,
          }),
          time,
        ),
      );
    // An old move, more than 2 s before the click, and one too far away for the server: dropped.
    move(900, 900, 1000);
    move(-1500, 10, 3990);
    // The approach from far outside the widget (it starts at x = 500, the box is at the origin).
    for (let i = 0; i < 20; i += 1) move(500 - i * 24, 300 - i * 14, 4000 + i * 30);
    control(element).dispatchEvent(
      withTime(
        new MouseEvent('click', { clientX: 20, clientY: 20, detail: 1, bubbles: true }),
        4620,
      ),
    );
    const trace = (await solved).trace ?? [];
    expect(trace.length).toBe(21);
    expect(trace[0]?.x).toBe(500);
    expect(trace.some((sample) => sample.x === 900)).toBe(false);
  });

  it('reports a touch tap as touch without an approach, and a screen reader click as keyboard', async () => {
    const touch = await mount(server());
    await settle(() => control(touch) !== null);
    const solvedTouch = solvedOnce(touch);
    control(touch).dispatchEvent(
      new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }),
    );
    control(touch).dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
    const tap = await solvedTouch;
    expect(tap.input).toBe('touch');
    expect(tap.trace).toBeUndefined();

    const reader = await mount(server());
    await settle(() => control(reader) !== null);
    const solvedReader = solvedOnce(reader);
    control(reader).dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
    expect((await solvedReader).input).toBe('keyboard');
  });

  it('marks a script-made activation as untrusted in the signals', async () => {
    const element = await mount(server());
    await settle(() => control(element) !== null);
    expect(element.signals.untrusted).toBeUndefined();
    const press = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    Object.defineProperty(press, 'isTrusted', { value: false });
    control(element).dispatchEvent(press);
    await solvedOnce(element);
    expect(element.signals.untrusted).toBe(true);
  });

  it('ignores moves and clicks after the element was removed', async () => {
    const element = await mount(server());
    await settle(() => control(element) !== null);
    const box = control(element);
    let solvedCount = 0;
    element.addEventListener('kelid-solved', () => (solvedCount += 1));
    element.remove();
    element.dispatchEvent(
      new PointerEvent('pointermove', { clientX: 1, clientY: 1, pointerType: 'mouse' }),
    );
    key(box, 'Enter');
    await sleep(50);
    expect(solvedCount).toBe(0);
  });
});

describe('escalation from the checkbox to a puzzle', () => {
  it('escalate() loads a puzzle into the same element and says so', async () => {
    const srv = server();
    const element = await mount(srv);
    await settle(() => control(element) !== null);
    const solved = solvedOnce(element);
    key(control(element), 'Enter');
    await solved;

    // The host's server answered `challenge_required` with `level: 'captcha'`.
    await element.escalate();
    await settle(
      () =>
        q(
          element,
          '[data-testid="puzzle-slider"], [data-testid^="puzzle-"]:not([data-testid="puzzle-checkbox"])',
        ) !== null,
    );
    expect(srv.requests.at(-1)).toMatchObject({ action: 'login', level: 'captcha' });
    expect(element.challenge?.level).toBe('captcha');
    expect(q(element, '[data-testid="puzzle-checkbox"]')).toBeNull();
    expect(element.solution).toBeUndefined();
    const note = q(element, '[data-testid="kelid-note"]') as HTMLElement;
    expect(note.hidden).toBe(false);
    expect(note.getAttribute('role')).toBe('status');
    expect(note.textContent).toBe('Please solve the puzzle');
    expect(q(element, '.title')?.hidden).toBe(false);
    expect((q(element, '[data-testid="kelid-confirm"]') as HTMLElement).hidden).toBe(false);

    // Still a puzzle after a plain reset with a reason (a wrong answer), a checkbox again without.
    await element.reset('invalid');
    expect(srv.requests.at(-1)).toMatchObject({ level: 'captcha' });
    await element.reset();
    await settle(() => control(element) !== null);
    expect(srv.requests.at(-1)).toMatchObject({ level: 'checkbox' });
  });

  it('shows the puzzle when the server answers a checkbox request with one (too many doubtful boxes)', async () => {
    const srv = server({ downgrade: true });
    const element = await mount(srv);
    await settle(() => element.challenge !== undefined);
    expect(srv.requests[0]).toMatchObject({ level: 'checkbox' });
    expect(element.challenge?.level).toBe('captcha');
    expect(q(element, '[data-testid="puzzle-checkbox"]')).toBeNull();
    expect(q(element, '[data-testid="kelid-note"]')?.textContent).toBe('Please solve the puzzle');
  });

  it('changing the level attribute switches between the box and the puzzle', async () => {
    const srv = server();
    const element = await mount(srv);
    await settle(() => control(element) !== null);
    element.setAttribute('level', 'captcha');
    await settle(() => element.challenge?.level === 'captcha');
    expect(q(element, '[data-testid="puzzle-checkbox"]')).toBeNull();
    element.setAttribute('level', 'checkbox');
    await settle(() => control(element) !== null);
    expect(element.challenge?.level).toBe('checkbox');
  });
});

describe('checkbox challenge validation (trust boundary)', () => {
  const pow = {
    algorithm: 'SHA-256',
    salt: 's',
    challenge: 'a'.repeat(64),
    maxNumber: 100,
    signature: 'x',
  };
  const valid = {
    id: 'abc',
    level: 'checkbox',
    pow,
    issuedAt: '2030-01-01T00:00:00.000Z',
    expiresAt: '2030-01-01T00:02:00.000Z',
  };

  it('accepts the checkbox shape', () => {
    expect(parseChallenge(valid).level).toBe('checkbox');
  });

  it.each([
    ['without proof of work', { pow: undefined }],
    [
      'with a picture',
      { image: 'data:image/png;base64,iVBORw0KGgo=', width: 10, height: 10, type: 'rotate' },
    ],
    ['with a prompt', { prompt: 'say hi' }],
    ['flagged accessible', { accessible: true }],
    ['with an unknown level', { level: 'robot' }],
  ])('rejects a checkbox challenge %s', (_name, overrides) => {
    expect(() => parseChallenge({ ...valid, ...overrides })).toThrow(/Malformed/);
  });
});
