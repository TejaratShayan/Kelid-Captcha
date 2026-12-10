import { KelidError } from './types.js';

/** A factor contributes `min(cap, units * perUnit)` points to the risk score. */
export interface Factor {
  readonly perUnit: number;
  readonly cap: number;
}

/**
 * Tunable weights and thresholds of the risk engine. Score bands: `allow` below `pow`, `pow`
 * from `pow`, `captcha` from `captcha`, `block` from `block`.
 *
 * One failed attempt is counted per account, IP, /24 prefix and device at once, so the weights are
 * chosen for the SUM. With the defaults (known device, one account): the 1st failure is allowed,
 * the 2nd needs proof of work, the 3rd and 4th a puzzle, the 5th within 15 minutes is blocked; a
 * new device is one step stricter. Bots are caught earlier by the client signals and by many
 * distinct accounts from one address or device.
 */
export interface RiskConfig {
  readonly thresholds: { readonly pow: number; readonly captcha: number; readonly block: number };
  readonly factors: {
    /** Failed attempts per entity and sliding window (units = failures in the window). */
    readonly accountFailures15m: Factor;
    readonly accountFailures24h: Factor;
    readonly ipFailures15m: Factor;
    readonly ipFailures24h: Factor;
    readonly ipPrefixFailures15m: Factor;
    readonly deviceFailures15m: Factor;
    /** Requests of this action per IP in the last minute. */
    readonly ipVelocity1m: Factor;
    /** Distinct subjects (usernames, phone numbers) beyond the first tried from one IP / device in 24 h. */
    readonly distinctSubjectsPerIp: Factor;
    readonly distinctSubjectsPerDevice: Factor;
  };
  /** Fixed additions (points). */
  readonly signals: {
    readonly newDevice: number;
    readonly fastFill: number;
    readonly webdriver: number;
    /** Synthetic JS-dispatched events (`event.isTrusted === false`). */
    readonly untrusted: number;
    /** Stealth / headless browser environment integrity anomalies. */
    readonly tampered: number;
    readonly missingJs: number;
    readonly automationUserAgent: number;
    /** The account has known devices but this request names none. */
    readonly noDevice: number;
  };
  /**
   * The optional checkbox level (only used when the checkbox is enabled on `createKelid`): a score
   * from `threshold` up to the `captcha` threshold asks for the checkbox instead of the invisible
   * proof of work. Must lie between `thresholds.pow` and `thresholds.captcha` (checked by `createGate`).
   * A keyboard or touch checkbox pass while the score is `assistedMargin` or more above
   * `threshold` is not accepted: a puzzle follows.
   */
  readonly checkbox: { readonly threshold: number; readonly assistedMargin: number };
  /** A form filled faster than this is not a human. */
  readonly minFillTimeMs: number;
  readonly attackMode: {
    /** Failures in the last `windowMinutes` across the whole deployment that switch it on. */
    readonly failuresThreshold: number;
    readonly windowMinutes: number;
    /** Added to every score while under attack. */
    readonly scoreBoost: number;
  };
  /** Points added when the counters could not be read (store outage): fail safe, stricter. */
  readonly degradedPenalty: number;
  /** `Retry-After` of a `block` decision. */
  readonly blockRetryAfterSeconds: number;
  /** Most entries kept per failure window (counts above it add nothing anyway). */
  readonly maxTrackedEntries: number;
  /** Known devices remembered per account. */
  readonly maxKnownDevices: number;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export const DEFAULT_RISK_CONFIG: RiskConfig = {
  thresholds: { pow: 30, captcha: 60, block: 90 },
  factors: {
    accountFailures15m: { perUnit: 7, cap: 60 },
    accountFailures24h: { perUnit: 3, cap: 30 },
    ipFailures15m: { perUnit: 4, cap: 45 },
    ipFailures24h: { perUnit: 1, cap: 20 },
    ipPrefixFailures15m: { perUnit: 1, cap: 30 },
    deviceFailures15m: { perUnit: 4, cap: 40 },
    ipVelocity1m: { perUnit: 2, cap: 30 },
    distinctSubjectsPerIp: { perUnit: 3, cap: 50 },
    distinctSubjectsPerDevice: { perUnit: 4, cap: 40 },
  },
  signals: {
    newDevice: 15,
    fastFill: 25,
    // A client that declares automation, or sends synthetic events, reaches the puzzle level on
    // its own (captcha threshold 60): a bot that admits it is one gets no cheaper path.
    webdriver: 60,
    untrusted: 60,
    tampered: 60,
    missingJs: 30,
    automationUserAgent: 40,
    noDevice: 5,
  },
  checkbox: { threshold: 45, assistedMargin: 10 },
  minFillTimeMs: 800,
  attackMode: { failuresThreshold: 300, windowMinutes: 5, scoreBoost: 30 },
  degradedPenalty: 30,
  blockRetryAfterSeconds: 300,
  maxTrackedEntries: 200,
  maxKnownDevices: 20,
};

function merge<T>(base: T, override: unknown, path: string): T {
  if (override === undefined) return base;
  if (typeof base === 'number') {
    if (typeof override !== 'number' || !Number.isFinite(override) || override < 0) {
      throw new KelidError(`risk config ${path} must be a finite number >= 0`, 'config');
    }
    return override as T;
  }
  if (typeof base === 'object' && base !== null) {
    if (typeof override !== 'object' || override === null) {
      throw new KelidError(`risk config ${path} must be an object`, 'config');
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(override)) {
      if (!(key in base)) throw new KelidError(`unknown risk config key ${path}.${key}`, 'config');
    }
    for (const [key, value] of Object.entries(base)) {
      out[key] = merge(value, (override as Record<string, unknown>)[key], `${path}.${key}`);
    }
    return out as T;
  }
  return base;
}

/** Merges overrides into the defaults and validates the result (throws `KelidError` 'config'). */
export function resolveRiskConfig(overrides: DeepPartial<RiskConfig> = {}): RiskConfig {
  const config = merge(DEFAULT_RISK_CONFIG, overrides, 'risk');
  const { pow, captcha, block } = config.thresholds;
  if (!(pow >= 1 && pow < captcha && captcha < block)) {
    throw new KelidError('risk thresholds must satisfy 1 <= pow < captcha < block', 'config');
  }
  if (config.attackMode.windowMinutes < 1 || config.attackMode.windowMinutes > 30) {
    throw new KelidError('risk attackMode.windowMinutes must be between 1 and 30', 'config');
  }
  if (config.maxTrackedEntries < 10) {
    throw new KelidError('risk maxTrackedEntries must be at least 10', 'config');
  }
  return config;
}
