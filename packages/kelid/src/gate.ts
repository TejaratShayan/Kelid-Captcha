import type { Clearance, ClearanceScope } from './clearance.js';
import { ipPrefix as ipPrefixOf } from './ip.js';
import { ADAPTIVE_POW_MAX } from './pow.js';
import type { Kelid } from './kelid.js';
import { createRateLimiter, type RateLimitRule, type RateLimiter } from './rate-limit.js';
import type { Risk, RiskAssessment, RiskContext, RiskKeys } from './risk.js';
import type { RiskLevel } from './risk-score.js';
import type { KelidStore } from './store.js';
import type { KelidChallenge, KelidFailureReason, KelidLevel, KelidType } from './types.js';

/** What a refused request should be answered with. */
export type GateErrorCode = 'challenge_required' | 'blocked' | 'rate_limited' | 'unavailable';

/**
 * Thrown by `gate.enforce` and `gate.challenge` instead of letting a request through. Map it to a
 * response with `status`, `body` and `headers` (the Express and Fastify helpers already do).
 */
export class KelidGateError extends Error {
  readonly status: 403 | 429 | 503;
  constructor(
    readonly code: GateErrorCode,
    readonly details: {
      /** `challenge_required`: what the client must solve before retrying. */
      readonly level?: KelidLevel;
      /** `challenge_required`: the action to request the challenge for. */
      readonly action?: string;
      /** `challenge_required`: present when a solution was refused (`expired` = fetch a fresh puzzle, nothing was judged). */
      readonly reason?: KelidFailureReason;
      readonly retryAfterSeconds?: number;
    } = {},
  ) {
    super(code);
    this.name = 'KelidGateError';
    this.status = code === 'challenge_required' ? 403 : code === 'unavailable' ? 503 : 429;
  }

  get retryAfterSeconds(): number | undefined {
    return this.details.retryAfterSeconds;
  }

  /** JSON body for the client: the level and reason, never which signal fired. */
  get body(): Record<string, unknown> {
    return {
      error: this.code,
      ...(this.details.level !== undefined && { level: this.details.level }),
      ...(this.details.action !== undefined && { action: this.details.action }),
      ...(this.details.reason !== undefined && { reason: this.details.reason }),
      ...(this.details.retryAfterSeconds !== undefined && {
        retryAfterSeconds: this.details.retryAfterSeconds,
      }),
    };
  }

  get headers(): Record<string, string> {
    return this.details.retryAfterSeconds === undefined
      ? {}
      : { 'Retry-After': String(this.details.retryAfterSeconds) };
  }
}

export interface GateRequest {
  readonly action: string;
  /** Address, and the account / subject when the action has one. */
  readonly keys: RiskKeys;
  readonly signals?: RiskContext['signals'];
  readonly userAgent?: string | undefined;
  /** The solution object the browser sent (the `kelid-solved` payload), if any. Untrusted. */
  readonly solution?: unknown;
  /**
   * How many costly actions this attempt represents (an SMS to send = 1). A clearance only
   * covers `costlyBudget` of them (see `createClearance`). Default 0.
   */
  readonly cost?: number;
  /** Never ask for less than this, whatever the score says (e.g. `captcha` before sending an SMS). */
  readonly minLevel?: Exclude<RiskLevel, 'allow' | 'block'>;
}

export interface GateResult {
  /** What was required before the attempt was let through (`allow`, or a level that was satisfied). */
  readonly level: RiskLevel;
  readonly assessment: RiskAssessment;
  /** A solved-puzzle clearance replaced the puzzle. */
  readonly cleared: boolean;
}

export interface ChallengeLimits {
  readonly perIp: RateLimitRule;
  readonly perIpPrefix: RateLimitRule;
  readonly perDevice: RateLimitRule;
}

export interface GateOptions {
  readonly kelid: Kelid;
  readonly risk: Risk;
  readonly store: KelidStore;
  readonly clearance?: Clearance;
  /**
   * Limits on issuing challenges (puzzle harvesting protection). Defaults: 20 per minute per IP,
   * 100 per minute per /24 (or /48), 20 per minute per device.
   */
  readonly challengeLimits?: Partial<ChallengeLimits> | false;
  readonly clock?: () => number;
  readonly onError?: (error: unknown) => void;
}

export interface Gate {
  /**
   * The call an endpoint makes first: assesses the attempt; when the score demands a challenge,
   * accepts the request only with a valid solution (otherwise throws `challenge_required`); when
   * it demands a block, throws `blocked` (429 + Retry-After). Store outages fail closed
   * (`unavailable`, 503) when a solution has to be checked.
   *
   * Afterwards report the result with `gate.recordOutcome`.
   */
  enforce(request: GateRequest): Promise<GateResult>;
  /** Reports how the attempt ended (feeds the risk counters). Never throws. */
  recordOutcome(
    request: Pick<GateRequest, 'action' | 'keys' | 'signals'>,
    outcome: 'success' | 'failure',
  ): Promise<void>;
  /** Issues a challenge, rate limited per IP, network prefix and device. */
  challenge(request: ChallengeRequest): Promise<KelidChallenge>;
  readonly kelid: Kelid;
  readonly risk: Risk;
  readonly limiter: RateLimiter<
    | 'challenge:ip'
    | 'challenge:prefix'
    | 'challenge:device'
    | 'challenge:accessible-ip'
    | 'challenge:accessible-device'
  >;
}

export interface ChallengeRequest {
  readonly action: string;
  readonly ip: string;
  readonly deviceId?: string | undefined;
  readonly avoid?: KelidType | undefined;
  /** Default `captcha`. */
  readonly level?: KelidLevel | undefined;
  /** Request an accessible non-visual challenge (when enabled on `kelid`). */
  readonly accessible?: boolean | undefined;
}

const DEFAULT_LIMITS: ChallengeLimits = {
  perIp: { limit: 20, windowSeconds: 60 },
  perIpPrefix: { limit: 100, windowSeconds: 60 },
  perDevice: { limit: 20, windowSeconds: 60 },
};

const POW_SCALE_WINDOW_MS = 15 * 60_000;

/**
 * The accessible (non-visual text) challenge is easier for a machine than a puzzle and the client
 * chooses it, so it is always rate limited (also when `challengeLimits` is false) and costs more
 * proof of work: an attacker cannot just pick it to skip the picture.
 */
const ACCESSIBLE_LIMIT = { limit: 5, windowSeconds: 15 * 60 };
const ACCESSIBLE_POW_FACTOR = 4;

const ORDER: Record<RiskLevel, number> = { allow: 0, pow: 1, captcha: 2, block: 3 };

/** Ties the layers together: rate limit, risk score, challenge, verification and clearance. */
export function createGate(options: GateOptions): Gate {
  const { kelid, risk, clearance } = options;
  const limits = {
    ...DEFAULT_LIMITS,
    ...(options.challengeLimits === false ? {} : options.challengeLimits),
  };
  const limiter = createRateLimiter({
    store: options.store,
    rules: {
      'challenge:ip': limits.perIp,
      'challenge:prefix': limits.perIpPrefix,
      'challenge:device': limits.perDevice,
      'challenge:accessible-ip': ACCESSIBLE_LIMIT,
      'challenge:accessible-device': ACCESSIBLE_LIMIT,
    },
    ...(options.clock !== undefined && { clock: options.clock }),
    ...(options.onError !== undefined && { onError: options.onError }),
  });
  const limited = options.challengeLimits !== false;

  const scopeOf = (request: GateRequest): ClearanceScope => ({
    action: request.action,
    ip: request.keys.ip,
    deviceId: request.signals?.deviceId,
    subject: request.keys.subject,
    account: request.keys.account,
  });
  /** A challenge is bound to the device, or to the address when there is none. */
  const bindOf = (ip: string, deviceId: string | undefined): string =>
    deviceId !== undefined ? `dev:${deviceId}` : `ip:${ip}`;

  /**
   * Adaptive proof of work: the work grows with the failures of this address and device in the
   * last 15 minutes (x2 per 2 failures, at most x8) and triples while the deployment is under
   * attack. Best effort: a store error leaves the base difficulty (never blocks issuing).
   */
  async function scalePow(request: ChallengeRequest): Promise<number | undefined> {
    const base = kelid.powDifficulty;
    if (base === undefined) return undefined;
    let factor = request.accessible === true ? ACCESSIBLE_POW_FACTOR : 1;
    try {
      if (await risk.isUnderAttack()) factor *= 3;
      const failures = await risk.failuresSince(
        { ip: request.ip },
        { signals: request.deviceId === undefined ? undefined : { deviceId: request.deviceId } },
        (options.clock ?? Date.now)() - POW_SCALE_WINDOW_MS,
      );
      factor *= Math.min(8, 2 ** Math.floor(failures / 2));
    } catch (error) {
      options.onError?.(error);
    }
    // The scaled work is capped at ADAPTIVE_POW_MAX so a slow phone still finishes within the
    // client's time budget; a higher configured base is never lowered.
    return factor === 1 ? undefined : Math.max(base, Math.min(ADAPTIVE_POW_MAX, base * factor));
  }

  return {
    kelid,
    risk,
    limiter,

    async enforce(request) {
      const context: RiskContext = { signals: request.signals, userAgent: request.userAgent };
      const assessment = await risk.assess(request.action, request.keys, context);
      const cost = request.cost ?? 0;
      let level: RiskLevel = assessment.level;
      if (
        request.minLevel !== undefined &&
        level !== 'block' &&
        ORDER[request.minLevel] > ORDER[level]
      ) {
        level = request.minLevel;
      }
      // Without proof of work there is no invisible level.
      if (level === 'pow' && !kelid.powEnabled) level = 'allow';
      const scope = scopeOf(request);

      if (level === 'allow') return { level, assessment, cleared: false };
      if (level === 'block') {
        // Block always wins, and a clearance does not outlive it.
        await clearance?.revoke(scope, 'block');
        throw new KelidGateError('blocked', {
          retryAfterSeconds: risk.config.blockRetryAfterSeconds,
        });
      }

      // A puzzle solved recently, with nothing suspicious since, waives the next one (not the pow).
      if (
        level === 'captcha' &&
        request.solution === undefined &&
        clearance !== undefined &&
        (await clearance.check(scope, assessment, cost))
      ) {
        return { level, assessment, cleared: true };
      }

      if (request.solution === undefined) {
        throw new KelidGateError('challenge_required', { level, action: request.action });
      }
      let verdict;
      try {
        verdict = await kelid.verify(request.solution, {
          action: request.action,
          bindTo: bindOf(request.keys.ip, request.signals?.deviceId),
          required: level,
        });
      } catch (error) {
        options.onError?.(error);
        throw new KelidGateError('unavailable', { retryAfterSeconds: 5 });
      }
      if (!verdict.ok) {
        // A judged failure (wrong answer, bad PoW or trace) feeds the risk engine to bound guessers;
        // `expired` was never judged so it does not penalise the caller.
        if (verdict.reason === 'invalid') {
          await risk.recordOutcome(request.action, request.keys, 'failure', {
            signals: request.signals,
          });
        }
        throw new KelidGateError('challenge_required', {
          level,
          action: request.action,
          reason: verdict.reason,
        });
      }
      if (level === 'captcha') await clearance?.grant(verdict.proof, scope, assessment, cost);
      return { level, assessment, cleared: false };
    },

    async recordOutcome(request, outcome) {
      await risk.recordOutcome(request.action, request.keys, outcome, { signals: request.signals });
    },

    async challenge(request) {
      if (limited) {
        const result = await limiter.consumeAll([
          ['challenge:ip', request.ip],
          ['challenge:prefix', ipPrefixOf(request.ip)],
          ['challenge:device', request.deviceId],
        ]);
        if (!result.allowed) {
          throw new KelidGateError('rate_limited', { retryAfterSeconds: result.retryAfterSeconds });
        }
      }
      if (request.accessible === true) {
        const result = await limiter.consumeAll([
          ['challenge:accessible-ip', request.ip],
          ['challenge:accessible-device', request.deviceId],
        ]);
        if (!result.allowed) {
          throw new KelidGateError('rate_limited', { retryAfterSeconds: result.retryAfterSeconds });
        }
      }
      try {
        const scaledPow = await scalePow(request);
        return await kelid.challenge({
          action: request.action,
          bindTo: bindOf(request.ip, request.deviceId),
          ...(request.avoid !== undefined && { avoid: request.avoid }),
          ...(request.level !== undefined && { level: request.level }),
          ...(request.accessible !== undefined && { accessible: request.accessible }),
          ...(scaledPow !== undefined && { powDifficulty: scaledPow }),
        });
      } catch (error) {
        if (
          error instanceof Error &&
          'code' in error &&
          (error as { code: string }).code === 'config'
        ) {
          throw error;
        }
        options.onError?.(error);
        const busy =
          error instanceof Error && 'code' in error && (error as { code: string }).code === 'busy';
        throw new KelidGateError(busy ? 'rate_limited' : 'unavailable', {
          retryAfterSeconds: (error as { retryAfterSeconds?: number }).retryAfterSeconds ?? 5,
        });
      }
    },
  };
}
