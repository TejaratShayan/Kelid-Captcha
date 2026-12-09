import { KelidCaptchaElement, type KelidErrorDetail } from './element.js';
import type { KelidSolution } from './types.js';

export { KelidCaptchaElement, type KelidErrorDetail, type ResetReason } from './element.js';
export {
  createKelidClient,
  EXPIRY_MARGIN_MS,
  isAccessible,
  isCheckbox,
  isPuzzle,
  KelidRequestError,
  msLeft,
  type KelidClient,
  type KelidClientOptions,
} from './client.js';
export { searchPow, solvePow, PowFailedError } from './pow.js';
export { collectSignals, deviceId } from './signals.js';
export { TraceRecorder, angleAround } from './trace.js';
export {
  MESSAGES,
  resolveMessages,
  detectLocale,
  format,
  localeDirection,
  registerLocale,
  supportedLocales,
  type BuiltInLocale,
  type Locale,
  type Messages,
  type MessageOverrides,
} from './i18n.js';
export type * from './types.js';

/** Attributes accepted by `<kelid-captcha>` (handy for React/Preact/Solid JSX augmentation). */
export interface KelidCaptchaAttributes {
  endpoint?: string;
  action?: string;
  locale?: 'fa' | 'en' | 'ar' | 'tr' | 'de' | 'fr' | 'es' | 'ru' | 'zh' | (string & {});
  theme?: 'light' | 'dark' | 'auto';
  level?: 'captcha' | 'checkbox' | 'pow';
  field?: string;
  manual?: boolean | string;
  accessible?: boolean | string;
}

/** Registers `<kelid-captcha>` (a no-op when it is already defined). */
export function defineKelid(tagName = 'kelid-captcha'): void {
  if (typeof customElements !== 'undefined' && customElements.get(tagName) === undefined) {
    customElements.define(tagName, KelidCaptchaElement);
  }
}

defineKelid();

declare global {
  interface HTMLElementTagNameMap {
    'kelid-captcha': KelidCaptchaElement;
  }
  interface HTMLElementEventMap {
    'kelid-solved': CustomEvent<KelidSolution>;
    'kelid-error': CustomEvent<KelidErrorDetail>;
    'kelid-expired': CustomEvent<void>;
  }
}
