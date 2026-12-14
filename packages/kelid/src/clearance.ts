import { createHash } from 'node:crypto';
import { ipPrefix } from './ip.js';
import type { Risk, RiskContext, RiskKeys } from './risk.js';
import type { RiskAssessment } from './risk-score.js';
import type { KelidStore } from './store.js';
import { KelidProof } from './types.js';

/** Who a clearance belongs to. `deviceId` is required: without a device there is no clearance. */
export interface ClearanceScope {
  readonly action: string;
  readonly ip: string;
  readonly deviceId: string | undefined;
  /** The username / phone number the action is about, when it has one (part of the key). */
  readonly subject?: string | undefined;
  /** The account failures are counted against (not part of the key). */
  readonly account?: string | undefined;
}

export type ClearanceEndReason =
  'automation' | 'attack-mode' | 'score-rise' | 'new-failures' | 'budget' | 'block' | 'manual';

export interface ClearanceOptions {
  readonly store: KelidStore;
  /** The risk engine, used to see whether anything suspicious happened since the grant. */
  readonly risk?: Risk;
  /** How long a solved puzzle stays valid. Default 1800 (30 minutes); 0 switches clearances off. */
  readonly ttlSeconds?: number;
  /**
   * Costly actions (an SMS, an email, a payment) a clearance may cover. The puzzle that earned
   * the clearance counts as the first one; when the budget is used up the next costly action needs
   * a new puzzle. Cheap actions (cost 0) are not limited. Default 3.
   */
  readonly costlyBudget?: number;
  /** Maps an action to its family; a puzzle solved for one action clears the whole family. Default: the action itself. */
  readonly family?: (action: string) => string;
  /** New failures (account/device/address) since the grant that end the clearance. Default 2. */
  readonly maxNewFailures?: number;
  /** A score this many points above the score at grant time ends the clearance. Default 25. */
  readonly scoreMargin?: number;
  readonly clock?: () => number;
  readonly onError?: (error: unknown) => void;
}

export interface Clearance {
  readonly enabled: boolean;
  /**
   * Remembers that this device solved a puzzle. Needs a `KelidProof` (only a verified answer
   * yields one) and never throws. Returns false when no clearance was granted (disabled, no
   * device, automation signals, store error). The proof's own use counts one costly action.
   */
  grant(
    proof: KelidProof,
    scope: ClearanceScope,
    assessment: Pick<RiskAssessment, 'score' | 'underAttack' | 'reasons' | 'degraded'>,
    cost?: number,
  ): Promise<boolean>;
  /**
   * Is there a valid clearance for this attempt? `cost` is the number of costly actions the
   * attempt represents (0 for an ordinary one). Ends the clearance (and answers false) when
   * something suspicious happened since the grant or the budget is used up.
   */
  check(
    scope: ClearanceScope,
    assessment: Pick<RiskAssessment, 'score' | 'underAttack' | 'reasons' | 'degraded'>,
    cost?: number,
  ): Promise<boolean>;
  /** Ends the clearance of this scope (a block, a password change, a logout). Never throws. */
  revoke(scope: ClearanceScope, reason?: ClearanceEndReason): Promise<void>;
}

interface StoredClearance {
  readonly grantedAtMs: number;
  /**
   * Unique generation of the grant (an atomic counter per scope), so two grants in the same
   * millisecond never share a budget. Absent in records written before it existed: their budget
   * stays keyed by `grantedAtMs` alone.
   */
  readonly gen?: number;
  readonly score: number;
  readonly underAttack: boolean;
}

/** Signals that name a script rather than a person; a clearance never survives them. */
const AUTOMATION_REASONS: readonly string[] = [
  'webdriver',
  'untrusted',
  'tampered',
  'automationUserAgent',
  'missingJs',
  'fastFill',
];

/**
 * Solve clearance: after a correct puzzle the device may skip the puzzle of the same action
 * family for `ttlSeconds`, instead of seeing one on every attempt. The invisible proof of work is
 * not waived.
 *
 * The record is keyed by action family + device + network prefix (/24, /48) + subject; it stores
 * the grant time and the risk score at that time and is not consumed by use. Every check ends it
 * (deletes it, so the next attempt needs a new puzzle) when something suspicious happened since:
 * new failures, a score rise, attack mode, automation signals, or the costly-action budget being
 * used up. With the store degraded a clearance is not honoured (fail safe, nothing is deleted).
 *
 * Races: a grant is one `INCR` (its generation) and one `SET` (concurrent grants: last wins, both valid, each with its own budget); the budget is an atomic
 * `INCR`, so of N concurrent costly actions exactly `costlyBudget` pass; a revoke is one `DEL`.
 */
export function createClearance(options: ClearanceOptions): Clearance {
  const ttl = options.ttlSeconds ?? 1800;
  const budget = options.costlyBudget ?? 3;
  const maxNewFailures = options.maxNewFailures ?? 2;
  const scoreMargin = options.scoreMargin ?? 25;
  const clock = options.clock ?? Date.now;
  const family = options.family ?? ((action: string) => action);
  const store = options.store;

  const keyOf = (scope: ClearanceScope): string | undefined =>
    scope.deviceId === undefined
      ? undefined
      : `clear:${hash(
          [
            family(scope.action),
            scope.deviceId,
            ipPrefix(scope.ip),
            scope.subject?.trim().toLowerCase() ?? '-',
          ].join('\u0000'),
        )}`;
  const isAutomated = (reasons: readonly string[]): boolean =>
    reasons.some((reason) => AUTOMATION_REASONS.includes(reason));
  const riskKeys = (scope: ClearanceScope): [RiskKeys, RiskContext] => [
    { ip: scope.ip, account: scope.account, subject: scope.subject },
    { signals: scope.deviceId === undefined ? undefined : { deviceId: scope.deviceId } },
  ];

  async function revokeKey(key: string): Promise<void> {
    try {
      await store.del(key);
    } catch (error) {
      options.onError?.(error);
    }
  }

  const budgetKey = (key: string, stored: StoredClearance): string =>
    stored.gen === undefined
      ? `${key}:budget:${stored.grantedAtMs}`
      : `${key}:budget:${stored.grantedAtMs}:${stored.gen}`;

  /** Consumes `cost` from the budget of this grant; false when it would exceed it. */
  async function spend(key: string, stored: StoredClearance, cost: number): Promise<boolean> {
    if (cost <= 0) return true;
    // `cost` may come from request data: a non-finite or huge value must neither pass for free
    // (NaN) nor spin the loop; anything beyond the budget is refused after `budget + 1` units.
    const units = Number.isFinite(cost) ? Math.min(Math.ceil(cost), budget + 1) : budget + 1;
    let used = 0;
    for (let unit = 0; unit < units; unit += 1) {
      used = await store.incr(budgetKey(key, stored), ttl + 60);
    }
    return used <= budget;
  }

  return {
    enabled: ttl > 0,

    async grant(proof, scope, assessment, cost = 0) {
      if (!(proof instanceof KelidProof) || proof.level !== 'captcha' || proof.accessible) {
        return false;
      }
      const key = keyOf(scope);
      if (ttl <= 0 || key === undefined || assessment.degraded) return false;
      // A script that solves puzzles gains nothing from a clearance.
      if (isAutomated(assessment.reasons)) return false;
      try {
        // One atomic counter per scope: the grant's unique generation (see StoredClearance.gen).
        const gen = await store.incr(`${key}:gen`, ttl + 60);
        const stored: StoredClearance = {
          grantedAtMs: clock(),
          gen,
          score: assessment.score,
          underAttack: assessment.underAttack,
        };
        await store.set(key, JSON.stringify(stored), ttl);
        // The puzzle just solved covers the action it was solved for.
        if (cost > 0) await spend(key, stored, cost);
      } catch (error) {
        options.onError?.(error);
        return false;
      }
      return true;
    },

    async check(scope, assessment, cost = 0) {
      const key = keyOf(scope);
      if (ttl <= 0 || key === undefined || assessment.degraded) return false;
      let stored: StoredClearance;
      try {
        const raw = await store.get(key);
        if (raw === null) return false;
        stored = JSON.parse(raw) as StoredClearance;
      } catch (error) {
        options.onError?.(error);
        return false;
      }
      let ended: ClearanceEndReason | undefined;
      if (isAutomated(assessment.reasons)) ended = 'automation';
      else if (assessment.underAttack && !stored.underAttack) ended = 'attack-mode';
      else if (assessment.score - stored.score > scoreMargin) ended = 'score-rise';
      else if (options.risk !== undefined) {
        try {
          const [keys, context] = riskKeys(scope);
          const failures = await options.risk.failuresSince(keys, context, stored.grantedAtMs);
          if (failures > maxNewFailures) ended = 'new-failures';
        } catch (error) {
          // Cannot tell whether new failures happened: do not honour the clearance this time.
          options.onError?.(error);
          return false;
        }
      }
      if (ended === undefined) {
        try {
          if (!(await spend(key, stored, cost))) ended = 'budget';
        } catch (error) {
          options.onError?.(error);
          return false;
        }
      }
      if (ended !== undefined) {
        await revokeKey(key);
        return false;
      }
      return true;
    },

    async revoke(scope) {
      const key = keyOf(scope);
      if (key !== undefined) await revokeKey(key);
    },
  };
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 24);
}
