import type { RiskConfig } from './risk-config.js';

/**
 * What the application must do before letting an action through. `checkbox` is never returned by
 * `levelFor`: the gate derives it from the score when the checkbox level is enabled.
 */
export type RiskLevel = 'allow' | 'pow' | 'checkbox' | 'captcha' | 'block';

/**
 * Signals the browser sends with a request (`@tejaratshayan/kelid-web` collects them: `collectSignals()`).
 * All are hints from an untrusted client: they can only make a request look MORE suspicious
 * to a careless attacker, never replace the server-side counters.
 */
export interface ClientSignals {
  /** Stable per-browser id (a random value kept in local storage). */
  readonly deviceId?: string | undefined;
  /** Milliseconds between the form being shown and being submitted. */
  readonly fillTimeMs?: number | undefined;
  /** `navigator.webdriver` or known automation runtime globals. */
  readonly webdriver?: boolean | undefined;
  /** True when synthetic JS-dispatched events (`event.isTrusted === false`) were observed. */
  readonly untrusted?: boolean | undefined;
  /** True when stealth/headless browser integrity anomalies were detected. */
  readonly tampered?: boolean | undefined;
  /** True when activated while the document was hidden (`visibilityState === 'hidden'`). */
  readonly hidden?: boolean | undefined;
  /** True when the client script ran at all (plain HTTP bots do not send it). */
  readonly jsOk?: boolean | undefined;
}

/** Counters read from the store for one assessment (plain numbers: scoring is a pure function). */
export interface RiskSnapshot {
  readonly accountFailures15m: number;
  readonly accountFailures24h: number;
  readonly ipFailures15m: number;
  readonly ipFailures24h: number;
  readonly ipPrefixFailures15m: number;
  readonly deviceFailures15m: number;
  readonly ipVelocity1m: number;
  readonly distinctSubjectsPerIp: number;
  readonly distinctSubjectsPerDevice: number;
  /** Failures across the deployment in the attack window. */
  readonly clusterFailures: number;
  /** The account has at least one remembered device. */
  readonly accountHasDevices: boolean;
  /** This request's device is among the account's remembered devices. */
  readonly deviceKnown: boolean;
}

export interface RiskInput {
  readonly snapshot: RiskSnapshot;
  readonly signals: ClientSignals | undefined;
  readonly userAgent: string | undefined;
  /** The counters could not be read. */
  readonly degraded?: boolean;
}

export interface RiskAssessment {
  readonly score: number;
  readonly level: RiskLevel;
  /** Names of the contributing factors: for logs and metrics only, never send them to clients. */
  readonly reasons: readonly string[];
  readonly underAttack: boolean;
  /** The store was unavailable: the score was computed without counters (plus a penalty). */
  readonly degraded: boolean;
}

export const AUTOMATION_UA =
  /(headless|headlesschrome|phantomjs|selenium|puppeteer|playwright|python-requests|python-urllib|aiohttp|httpx|curl\/|wget\/|go-http-client|okhttp\/[0-3]\.|java\/|libwww|scrapy|node-fetch|undici|axios\/|got\/|superagent|mechanize|colly|deno\/|bun\/|postmanruntime|insomnia)/i;

/** Maps a score to the required level. */
export function levelFor(score: number, config: RiskConfig): RiskLevel {
  if (score >= config.thresholds.block) return 'block';
  if (score >= config.thresholds.captcha) return 'captcha';
  if (score >= config.thresholds.pow) return 'pow';
  return 'allow';
}

export const EMPTY_SNAPSHOT: RiskSnapshot = {
  accountFailures15m: 0,
  accountFailures24h: 0,
  ipFailures15m: 0,
  ipFailures24h: 0,
  ipPrefixFailures15m: 0,
  deviceFailures15m: 0,
  ipVelocity1m: 0,
  distinctSubjectsPerIp: 0,
  distinctSubjectsPerDevice: 0,
  clusterFailures: 0,
  accountHasDevices: false,
  deviceKnown: false,
};

/** Pure scoring: the same input and config always give the same result. */
export function scoreRisk(input: RiskInput, config: RiskConfig): RiskAssessment {
  const { snapshot, signals, userAgent } = input;
  const reasons: string[] = [];
  let score = 0;
  const add = (reason: string, points: number): void => {
    if (points <= 0) return;
    score += points;
    reasons.push(reason);
  };

  for (const name of Object.keys(config.factors) as (keyof RiskConfig['factors'])[]) {
    const factor = config.factors[name];
    // One subject is the normal case: only the subjects beyond the first count.
    const units = name.startsWith('distinctSubjects')
      ? Math.max(0, snapshot[name] - 1)
      : snapshot[name];
    add(name, Math.min(factor.cap, units * factor.perUnit));
  }

  const weights = config.signals;
  if (snapshot.accountHasDevices) {
    if (signals?.deviceId === undefined) add('noDevice', weights.noDevice);
    else if (!snapshot.deviceKnown) add('newDevice', weights.newDevice);
  }
  if (signals?.fillTimeMs !== undefined && signals.fillTimeMs < config.minFillTimeMs) {
    add('fastFill', weights.fastFill);
  }
  if (signals?.webdriver === true) add('webdriver', weights.webdriver);
  if (signals?.untrusted === true) add('untrusted', weights.untrusted);
  if (signals?.tampered === true) add('tampered', weights.tampered);
  // A browser client always runs the probe; plain HTTP bots do not send the signal at all.
  if (signals?.jsOk !== true) add('missingJs', weights.missingJs);
  if (userAgent === undefined || userAgent === '' || AUTOMATION_UA.test(userAgent)) {
    add('automationUserAgent', weights.automationUserAgent);
  }

  const underAttack = snapshot.clusterFailures >= config.attackMode.failuresThreshold;
  if (underAttack) add('attackMode', config.attackMode.scoreBoost);
  if (input.degraded === true) add('degraded', config.degradedPenalty);

  const rounded = Math.round(score);
  return {
    score: rounded,
    level: levelFor(rounded, config),
    reasons,
    underAttack,
    degraded: input.degraded === true,
  };
}
