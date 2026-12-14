import { createHash } from 'node:crypto';
import { ipPrefix } from './ip.js';
import { type DeepPartial, resolveRiskConfig, type RiskConfig } from './risk-config.js';
import {
  type ClientSignals,
  EMPTY_SNAPSHOT,
  type RiskAssessment,
  type RiskSnapshot,
  scoreRisk,
} from './risk-score.js';
import type { KelidStore } from './store.js';

export type { ClientSignals, RiskAssessment, RiskLevel, RiskSnapshot } from './risk-score.js';

/** Who is acting. The address is required; the rest sharpens the picture when known. */
export interface RiskKeys {
  readonly ip: string;
  /** The account being attacked or used (user id, or the normalised username). */
  readonly account?: string | undefined;
  /** What the client claims to try: username, phone number, ... (enumeration detection). */
  readonly subject?: string | undefined;
}

export interface RiskContext {
  readonly signals?: ClientSignals | undefined;
  readonly userAgent?: string | undefined;
}

export interface RiskOptions {
  readonly store: KelidStore;
  /** Overrides of the documented defaults (see `RiskConfig`). */
  readonly config?: DeepPartial<RiskConfig>;
  readonly clock?: () => number;
  /** Receives store errors (logging). Assessments never throw for store errors. */
  readonly onError?: (error: unknown) => void;
}

export interface Risk {
  readonly config: RiskConfig;
  /**
   * Scores the attempt and counts it (velocity and distinct-subject statistics include this
   * request). Call before doing the work; report the result with `recordOutcome`. A store outage
   * does not throw: the assessment is computed from the client signals alone, gets
   * `degradedPenalty` points (stricter) and is flagged `degraded`.
   */
  assess(action: string, keys: RiskKeys, context?: RiskContext): Promise<RiskAssessment>;
  /**
   * Reports how the attempt ended. A failure raises the future scores of the account, address,
   * network prefix and device; a success forgets the failures counted against the account and
   * remembers the device as trusted for it. Best effort: never throws.
   */
  recordOutcome(
    action: string,
    keys: RiskKeys,
    outcome: 'success' | 'failure',
    context?: RiskContext,
  ): Promise<void>;
  /** Failures counted against the account, device or address since `sinceMs`. Throws on store errors. */
  failuresSince(keys: RiskKeys, context: RiskContext, sinceMs: number): Promise<number>;
  /** True when cluster-wide failures in the attack window have crossed `attackMode.failuresThreshold`. */
  isUnderAttack(): Promise<boolean>;
}

const MINUTE_MS = 60_000;
const DAY_SECONDS = 86_400;
const WINDOW_15M_MS = 15 * MINUTE_MS;
const WINDOW_24H_MS = 24 * 60 * MINUTE_MS;
const KNOWN_DEVICE_TTL_SECONDS = 90 * DAY_SECONDS;
const DISTINCT_CAP = 1000;

/**
 * Adaptive risk engine: turns recent behaviour around an action into a score and a level
 * (`allow` | `pow` | `captcha` | `block`), see `RiskConfig` for the weights.
 *
 * Store layout (all keys expire): failure windows per account, IP, /24 prefix and device;
 * a velocity window per action and IP; sets of distinct subjects per IP and device; the known
 * devices of an account; per-minute failure counters for the attack switch. Every update is a
 * commutative add or an atomic script, so concurrent requests never lose a count.
 *
 * Identifiers are hashed before they reach the store.
 */
export function createRisk(options: RiskOptions): Risk {
  return withCanonicalKeys(createRiskEngine(options));
}

/**
 * Account and subject are attacker-chosen strings: `Bob`, ` bob ` and a full-width spelling of
 * `bob` must land on the counters of `bob`, otherwise a guesser dodges its own failure window by
 * changing the spelling. Applied once at the edge so every method sees the same keys.
 */
function withCanonicalKeys(risk: Risk): Risk {
  const canon = (value: string | undefined): string | undefined =>
    value?.normalize('NFKC').trim().toLowerCase();
  const keysOf = (keys: RiskKeys): RiskKeys => ({
    ...keys,
    account: canon(keys.account),
    subject: canon(keys.subject),
  });
  return {
    config: risk.config,
    assess: (action, keys, context) => risk.assess(action, keysOf(keys), context),
    recordOutcome: (action, keys, outcome, context) =>
      risk.recordOutcome(action, keysOf(keys), outcome, context),
    failuresSince: (keys, context, sinceMs) => risk.failuresSince(keysOf(keys), context, sinceMs),
    isUnderAttack: () => risk.isUnderAttack(),
  };
}

function createRiskEngine(options: RiskOptions): Risk {
  const config = resolveRiskConfig(options.config);
  const store = options.store;
  const clock = options.clock ?? Date.now;

  const failureKeys = (keys: RiskKeys, device: string | undefined): string[] =>
    [
      ['acct', keys.account],
      ['ip', keys.ip],
      ['prefix', ipPrefix(keys.ip)],
      ['dev', device],
    ].flatMap(([dimension, id]) =>
      id === undefined ? [] : [`risk:fail:${dimension}:${hash(id)}`],
    );
  const clusterKey = (timeMs: number): string => `risk:cluster:${Math.floor(timeMs / MINUTE_MS)}`;

  /**
   * Failures of the deployment in the attack window. A bucket that is not a finite non-negative
   * number is corrupted (it can only come from outside this library): it counts as zero and is
   * reported, so one bad bucket never turns the whole sum into NaN and silently disables attack
   * mode (every comparison with NaN is false).
   */
  const sumCluster = (items: readonly (string | null)[]): number => {
    let total = 0;
    for (const item of items) {
      if (item === null) continue;
      const value = Number(item);
      if (Number.isFinite(value) && value >= 0) total += value;
      else options.onError?.(new Error('corrupted cluster failure counter'));
    }
    return total;
  };

  async function readSnapshot(
    action: string,
    keys: RiskKeys,
    device: string | undefined,
  ): Promise<RiskSnapshot> {
    const now = clock();
    const count = async (
      dimension: string,
      id: string | undefined,
      since: number,
    ): Promise<number> =>
      id === undefined ? 0 : store.windowCount(`risk:fail:${dimension}:${hash(id)}`, since);

    // This attempt counts towards velocity and the distinct-subject statistics.
    const velocityKey = `risk:vel:${action}:${hash(keys.ip)}`;
    await store.windowAdd(velocityKey, now, 2 * MINUTE_MS, 200);
    const distinct = async (dimension: string, id: string | undefined): Promise<number> => {
      if (id === undefined) return 0;
      const key = `risk:distinct:${dimension}:${hash(id)}`;
      return keys.subject === undefined
        ? store.distinctCount(key)
        : store.distinctAdd(key, hash(keys.subject), DAY_SECONDS, DISTINCT_CAP);
    };
    const devicesKey =
      keys.account === undefined ? undefined : `risk:devices:${hash(keys.account)}`;
    const buckets = Array.from({ length: config.attackMode.windowMinutes }, (_, index) =>
      clusterKey(now - index * MINUTE_MS),
    );

    const [
      accountFailures15m,
      accountFailures24h,
      ipFailures15m,
      ipFailures24h,
      ipPrefixFailures15m,
      deviceFailures15m,
      ipVelocity1m,
      distinctSubjectsPerIp,
      distinctSubjectsPerDevice,
      deviceCount,
      deviceKnown,
      cluster,
    ] = await Promise.all([
      count('acct', keys.account, now - WINDOW_15M_MS),
      count('acct', keys.account, now - WINDOW_24H_MS),
      count('ip', keys.ip, now - WINDOW_15M_MS),
      count('ip', keys.ip, now - WINDOW_24H_MS),
      count('prefix', ipPrefix(keys.ip), now - WINDOW_15M_MS),
      count('dev', device, now - WINDOW_15M_MS),
      store.windowCount(velocityKey, now - MINUTE_MS),
      distinct('ip', keys.ip),
      distinct('dev', device),
      devicesKey === undefined ? 0 : store.distinctCount(devicesKey),
      devicesKey === undefined || device === undefined
        ? false
        : store.distinctHas(devicesKey, hash(device)),
      Promise.all(buckets.map((bucket) => store.get(bucket))),
    ]);

    return {
      accountFailures15m,
      accountFailures24h,
      ipFailures15m,
      ipFailures24h,
      ipPrefixFailures15m,
      deviceFailures15m,
      ipVelocity1m,
      distinctSubjectsPerIp,
      distinctSubjectsPerDevice,
      clusterFailures: sumCluster(cluster),
      accountHasDevices: deviceCount > 0,
      deviceKnown,
    };
  }

  return {
    config,

    async assess(action, keys, context = {}) {
      let snapshot: RiskSnapshot = EMPTY_SNAPSHOT;
      let degraded = false;
      try {
        snapshot = await readSnapshot(action, keys, context.signals?.deviceId);
      } catch (error) {
        degraded = true;
        options.onError?.(error);
      }
      return scoreRisk(
        { snapshot, signals: context.signals, userAgent: context.userAgent, degraded },
        config,
      );
    },

    async recordOutcome(action, keys, outcome, context = {}) {
      void action;
      const now = clock();
      const device = context.signals?.deviceId;
      try {
        if (outcome === 'failure') {
          // The failure windows keep 24 h of history; counts above the cap add no score anyway.
          await Promise.all([
            ...failureKeys(keys, device).map((key) =>
              store.windowAdd(key, now, WINDOW_24H_MS + MINUTE_MS, config.maxTrackedEntries),
            ),
            (async () => {
              const bucket = clusterKey(now);
              await store.incr(bucket, (config.attackMode.windowMinutes + 1) * 60);
            })(),
          ]);
        } else if (keys.account !== undefined) {
          // The legitimate owner got in: forget the failures counted against the account and
          // trust the device for it.
          await store.del(`risk:fail:acct:${hash(keys.account)}`);
          if (device !== undefined) {
            await store.distinctAdd(
              `risk:devices:${hash(keys.account)}`,
              hash(device),
              KNOWN_DEVICE_TTL_SECONDS,
              config.maxKnownDevices,
            );
          }
        }
      } catch (error) {
        options.onError?.(error);
      }
    },

    async failuresSince(keys, context, sinceMs) {
      const device = context.signals?.deviceId;
      const dimensions: [string, string | undefined][] = [
        ['acct', keys.account],
        ['ip', keys.ip],
        ['dev', device],
      ];
      const counts = await Promise.all(
        dimensions.map(([dimension, id]) =>
          id === undefined ? 0 : store.windowCount(`risk:fail:${dimension}:${hash(id)}`, sinceMs),
        ),
      );
      // One failed attempt is counted in every dimension: the largest one is the number of attempts.
      return Math.max(0, ...counts);
    },

    async isUnderAttack() {
      const now = clock();
      try {
        const buckets = await Promise.all(
          Array.from({ length: config.attackMode.windowMinutes }, (_, minute) =>
            store.get(clusterKey(now - minute * MINUTE_MS)),
          ),
        );
        return sumCluster(buckets) >= config.attackMode.failuresThreshold;
      } catch {
        return false;
      }
    },
  };
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 24);
}
