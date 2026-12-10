import type { Gate } from '../gate.js';
import { KelidGateError } from '../gate.js';
import type { Kelid } from '../kelid.js';
import type { ClientSignals } from '../risk-score.js';
import {
  KelidError,
  KELID_LEVELS,
  KELID_TYPES,
  type KelidLevel,
  type KelidType,
} from '../types.js';

/** A framework-free response. */
export interface HandlerResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

export interface RequestInfo {
  /** The client address; use `clientIp(req, { trustProxy })`. */
  readonly ip: string;
  /** The client's user agent: lets a `checkbox` challenge notice that its answer comes from another client. */
  readonly userAgent?: string | undefined;
}

export interface ChallengeHandlerOptions {
  /**
   * The actions a browser may request a challenge for. Anything else is refused (400). Default:
   * any non-empty string of at most 128 characters.
   */
  readonly actions?: readonly string[];
}

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/**
 * `POST /kelid/challenge` without a framework: validates the body (`{ action, level?, avoid?,
 * deviceId? }`) and returns the response to send. With a `Gate` the request is rate limited per
 * IP, network prefix and device; with a bare `Kelid` it is not (rate limit it yourself).
 */
export async function handleChallengeRequest(
  source: Kelid | Gate,
  body: unknown,
  request: RequestInfo,
  options: ChallengeHandlerOptions = {},
): Promise<HandlerResponse> {
  const bad = (message: string): HandlerResponse => ({
    status: 400,
    headers: NO_STORE,
    body: { error: 'bad_request', message },
  });
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    return bad('JSON object expected');
  const input = body as Record<string, unknown>;
  const action = input.action;
  if (typeof action !== 'string' || action === '' || action.length > 128)
    return bad('action is required');
  if (options.actions !== undefined && !options.actions.includes(action))
    return bad('unknown action');
  if (input.avoid !== undefined && !KELID_TYPES.includes(input.avoid as KelidType))
    return bad('invalid avoid');
  if (input.level !== undefined && !KELID_LEVELS.includes(input.level as KelidLevel))
    return bad('invalid level');
  const deviceId = input.deviceId;
  // Empty is refused like in `parseSignals`: it would bind every such client to one shared `dev:`.
  if (
    deviceId !== undefined &&
    (typeof deviceId !== 'string' || deviceId.length === 0 || deviceId.length > 128)
  ) {
    return bad('invalid deviceId');
  }
  if (input.accessible !== undefined && typeof input.accessible !== 'boolean') {
    return bad('invalid accessible');
  }
  const avoid = input.avoid as KelidType | undefined;
  const level = input.level as KelidLevel | undefined;
  const accessible = input.accessible as boolean | undefined;

  try {
    const challenge = isGate(source)
      ? await source.challenge({
          action,
          ip: request.ip,
          deviceId,
          avoid,
          level,
          accessible,
          userAgent: request.userAgent,
        })
      : await source.challenge({
          action,
          bindTo: deviceId !== undefined ? `dev:${deviceId}` : `ip:${request.ip}`,
          ...(avoid !== undefined && { avoid }),
          ...(level !== undefined && { level }),
          ...(accessible !== undefined && { accessible }),
        });
    return { status: 200, headers: NO_STORE, body: challenge };
  } catch (error) {
    return errorResponse(error);
  }
}

/** Maps a gate or generator error to a response; anything else is a plain 500 without details. */
export function errorResponse(error: unknown): HandlerResponse {
  if (error instanceof KelidGateError) {
    return { status: error.status, headers: { ...NO_STORE, ...error.headers }, body: error.body };
  }
  if (error instanceof KelidError && error.code === 'busy') {
    return {
      status: 429,
      headers: { ...NO_STORE, 'Retry-After': String(error.retryAfterSeconds ?? 2) },
      body: { error: 'rate_limited', retryAfterSeconds: error.retryAfterSeconds ?? 2 },
    };
  }
  if (error instanceof KelidError && error.code === 'config') {
    return {
      status: 400,
      headers: NO_STORE,
      body: { error: 'bad_request', message: error.message },
    };
  }
  return { status: 500, headers: NO_STORE, body: { error: 'internal' } };
}

function isGate(source: Kelid | Gate): source is Gate {
  return 'enforce' in source;
}

/** Minimal shape of the request objects the helpers read (Express, Fastify, Node http). */
export interface RequestLike {
  readonly ip?: string | undefined;
  readonly socket?: { readonly remoteAddress?: string | undefined } | undefined;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

/**
 * The client address. `X-Forwarded-For` is ignored unless `trustProxy` is true (set it only when
 * your proxy overwrites the header; otherwise a client can pick its own address and defeat every
 * per-address limit). With `trustProxy` the right-most entry is used (the one your proxy added).
 */
export function clientIp(request: RequestLike, options: { trustProxy?: boolean } = {}): string {
  if (options.trustProxy === true) {
    const forwarded = request.headers['x-forwarded-for'];
    const value = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
    const last = value?.split(',').at(-1)?.trim();
    if (last !== undefined && last !== '') return last;
  }
  return request.ip ?? request.socket?.remoteAddress ?? 'unknown';
}

export function userAgentOf(request: RequestLike): string | undefined {
  const value = request.headers['user-agent'];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Validates untrusted `kelidSignals` from an HTTP request body (trust boundary).
 * Drops invalid field types or oversized values instead of crashing downstream hashing or scoring.
 */
export function parseSignals(raw: unknown): ClientSignals | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const deviceId =
    typeof obj.deviceId === 'string' && obj.deviceId.length > 0 && obj.deviceId.length <= 128
      ? obj.deviceId
      : undefined;
  const fillTimeMs =
    typeof obj.fillTimeMs === 'number' &&
    Number.isFinite(obj.fillTimeMs) &&
    obj.fillTimeMs >= 0 &&
    obj.fillTimeMs <= 86_400_000
      ? obj.fillTimeMs
      : undefined;
  const webdriver = typeof obj.webdriver === 'boolean' ? obj.webdriver : undefined;
  const untrusted = typeof obj.untrusted === 'boolean' ? obj.untrusted : undefined;
  const tampered = typeof obj.tampered === 'boolean' ? obj.tampered : undefined;
  const hidden = typeof obj.hidden === 'boolean' ? obj.hidden : undefined;
  const jsOk = typeof obj.jsOk === 'boolean' ? obj.jsOk : undefined;
  if (
    deviceId === undefined &&
    fillTimeMs === undefined &&
    webdriver === undefined &&
    untrusted === undefined &&
    tampered === undefined &&
    hidden === undefined &&
    jsOk === undefined
  ) {
    return undefined;
  }
  return {
    deviceId,
    fillTimeMs,
    webdriver,
    ...(untrusted !== undefined && { untrusted }),
    ...(tampered !== undefined && { tampered }),
    ...(hidden !== undefined && { hidden }),
    jsOk,
  };
}
