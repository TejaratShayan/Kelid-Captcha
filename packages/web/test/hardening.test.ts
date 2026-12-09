// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KelidRequestError, type KelidCaptchaElement } from '../src/index.js';
import { parseChallenge } from '../src/client.js';
import { collectSignals } from '../src/signals.js';
import { solvePow } from '../src/pow.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const valid = {
  id: 'abc',
  level: 'captcha',
  type: 'rotate',
  image: PNG,
  width: 240,
  height: 240,
  issuedAt: '2030-01-01T00:00:00.000Z',
  expiresAt: '2030-01-01T00:02:00.000Z',
};

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('challenge response validation (trust boundary)', () => {
  it('accepts a well-formed challenge', () => {
    expect(parseChallenge(valid).id).toBe('abc');
  });

  it.each([
    ['not an object', 'x'],
    ['missing id', { ...valid, id: undefined }],
    ['remote image', { ...valid, image: 'https://evil.example/x.png' }],
    ['javascript url', { ...valid, image: 'javascript:alert(1)' }],
    ['svg with quote injection', { ...valid, piece: 'data:image/png;base64,AAAA" onerror="x' }],
    ['unknown type', { ...valid, type: 'nope' }],
    ['absurd width', { ...valid, width: 1e9 }],
    ['NaN height', { ...valid, height: Number.NaN }],
    [
      'bad pow',
      { ...valid, pow: { algorithm: 'SHA-256', salt: 's', challenge: 'zz', maxNumber: 5 } },
    ],
  ])('refuses %s', (_name, body) => {
    expect(() => parseChallenge(body)).toThrow(KelidRequestError);
  });
});

describe('automation probes', () => {
  it('flags navigator.webdriver, headless user agents and driver globals', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/120', webdriver: false });
    expect(collectSignals().webdriver).toBe(false);
    vi.stubGlobal('navigator', { webdriver: true });
    expect(collectSignals().webdriver).toBe(true);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 HeadlessChrome/120' });
    expect(collectSignals().webdriver).toBe(true);
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/120' });
    vi.stubGlobal('__webdriver_evaluate', () => 1);
    expect(collectSignals().webdriver).toBe(true);
  });

  it('never throws when a probe is hostile', () => {
    vi.stubGlobal('navigator', {
      get webdriver(): boolean {
        throw new Error('boom');
      },
    });
    expect(collectSignals().webdriver).toBe(false);
    expect(collectSignals().jsOk).toBe(true);
  });
});

describe('proof of work lifecycle', () => {
  it('rejects at once for a signal that is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      solvePow(
        {
          algorithm: 'SHA-256',
          salt: 's',
          challenge: '0'.repeat(64),
          maxNumber: 10,
          signature: '',
        },
        controller.signal,
      ),
    ).rejects.toThrow();
  });
});

describe('<kelid-captcha> hardening', () => {
  const mountWith = (body: unknown, status = 200) => {
    const element = document.createElement('kelid-captcha') as KelidCaptchaElement;
    element.fetch = (async () => ({
      ok: status === 200,
      status,
      headers: { get: () => null },
      json: async () => body,
    })) as unknown as typeof fetch;
    document.body.append(element);
    return element;
  };
  const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

  it('shows an error and builds no picture for a tampered response', async () => {
    const element = mountWith({ ...valid, image: 'https://evil.example/x.png' });
    const errors: unknown[] = [];
    element.addEventListener('kelid-error', (event) => errors.push((event as CustomEvent).detail));
    await wait();
    expect(errors).toHaveLength(1);
    expect(element.shadowRoot?.querySelector('img')).toBeNull();
  });

  it('marks script-made events as untrusted in the signals', async () => {
    const element = mountWith(valid);
    await wait();
    expect(element.signals.untrusted).toBeUndefined();
    const disc = element.shadowRoot?.querySelector('[data-testid="rotate-disc"]');
    // Some DOM implementations mark every event as trusted: force the browser's value for script events.
    const press = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true });
    Object.defineProperty(press, 'isTrusted', { value: false });
    disc?.dispatchEvent(press);
    expect(element.signals.untrusted).toBe(true);
  });

  it('ring: Up/Down arrows turn the ring like a slider', async () => {
    const element = mountWith({ ...valid, type: 'ring', piece: PNG, pieceWidth: 136 });
    await wait();
    const disc = element.shadowRoot?.querySelector('[data-testid="ring-disc"]') as HTMLElement;
    disc.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(disc.getAttribute('aria-valuenow')).toBe('5');
    disc.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(disc.getAttribute('aria-valuenow')).toBe('0');
  });

  it('reset() on a detached element does nothing (no request, no stale state)', async () => {
    const element = mountWith(valid);
    await wait();
    element.remove();
    await expect(element.reset('invalid')).resolves.toBeUndefined();
    expect(element.challenge).toBeUndefined();
  });
});

describe('proof of work time budget', () => {
  it('grows with the search size between 30 s and 2 min', async () => {
    const { powDeadlineMs } = await import('../src/pow.js');
    expect(powDeadlineMs(100_000)).toBe(30_000);
    expect(powDeadlineMs(5_000_000)).toBe(50_000);
    expect(powDeadlineMs(50_000_000)).toBe(120_000);
  });
});
