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

const AUTOMATION_GLOBALS = [
  '__playwright__binding__',
  '__pwInitScripts',
  '__nightmare',
  '_phantom',
  'callPhantom',
  'domAutomation',
  'domAutomationController',
  '__webdriver_evaluate',
  '__selenium_evaluate',
  '__webdriver_script_fn',
  '__driver_evaluate',
  '__fxdriver_evaluate',
  '_Selenium_IDE_Recorder',
] as const;

/** ChromeDriver leaves a `cdc_` / `$cdc_` property on `document`; Selenium 3 a `$wdc_` one. */
const DRIVER_KEY = /^\$?(?:cdc|wdc)_/;

/**
 * Does the page look driven by automation? Every probe is guarded: an odd browser, a frozen
 * global or a hostile getter must never break the widget, and a failed probe counts as "no".
 */
function detectAutomation(): boolean {
  try {
    if (globalThis.navigator?.webdriver === true) return true;
    if (/HeadlessChrome/.test(globalThis.navigator?.userAgent ?? '')) return true;
    const g = globalThis as Record<string, unknown>;
    for (const key of AUTOMATION_GLOBALS) {
      if (key in g && g[key] !== undefined) return true;
    }
    if (typeof document !== 'undefined') {
      for (const key of Object.keys(document)) if (DRIVER_KEY.test(key)) return true;
    }
  } catch {
    // Probing is best effort.
  }
  return false;
}

/**
 * Hints for the server's risk scoring: a stable device id, `navigator.webdriver` / automation
 * runtime probes, whether synthetic untrusted JS events were observed, that the client script ran
 * at all, and how long the user took (`fillTimeMs`, measured from `since`). They are untrusted
 * hints: send them with the solution and let the server weigh them.
 */
export function collectSignals(
  since: number = Date.now(),
  extra?: { readonly untrusted?: boolean },
): ClientSignals {
  return {
    deviceId: deviceId(),
    fillTimeMs: Math.max(0, Date.now() - since),
    webdriver: detectAutomation(),
    ...(extra?.untrusted === true && { untrusted: true }),
    jsOk: true,
  };
}
