import type { ClientSignals } from './types.js';

const STORAGE_KEY = 'kelid:device';

/** A random per-browser id kept in local storage (falls back to a per-page id without it). */
export function deviceId(): string {
  const make = (): string => {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  };
  try {
    const existing = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (existing !== null && existing !== undefined && /^[0-9a-f]{32}$/.test(existing))
      return existing;
    const created = make();
    globalThis.localStorage?.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    return make();
  }
}

/**
 * Hints for the server's risk scoring: a stable device id, `navigator.webdriver`, that the client
 * script ran at all, and how long the user took (`fillTimeMs`, measured from `since`). They are
 * untrusted hints: send them with the solution and let the server weigh them.
 */
export function collectSignals(since: number = Date.now()): ClientSignals {
  return {
    deviceId: deviceId(),
    fillTimeMs: Math.max(0, Date.now() - since),
    webdriver: globalThis.navigator?.webdriver === true,
    jsOk: true,
  };
}
