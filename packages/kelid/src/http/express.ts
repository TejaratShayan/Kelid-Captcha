import type { Gate, GateRequest, GateResult } from '../gate.js';
import type { Kelid } from '../kelid.js';
import type { ClientSignals, RiskKeys } from '../risk.js';
import {
  type ChallengeHandlerOptions,
  clientIp,
  errorResponse,
  handleChallengeRequest,
  outcomeOfStatus,
  parseSignals,
  type RequestLike,
  userAgentOf,
} from './common.js';

/** The slice of an Express request/response the helpers use (no dependency on express types). */
export interface ExpressRequest extends RequestLike {
  method?: string;
  path?: string;
  url?: string;
  body?: unknown;
  kelid?: GateResult;
  on?(event: string, listener: (...args: never[]) => void): unknown;
}
export interface ExpressResponse {
  status(code: number): ExpressResponse;
  set(headers: Record<string, string>): ExpressResponse;
  json(body: unknown): unknown;
}
type Next = (error?: unknown) => void;
export type ExpressMiddleware = (req: ExpressRequest, res: ExpressResponse, next: Next) => void;

export interface KelidExpressOptions extends ChallengeHandlerOptions {
  /** Route of the challenge endpoint. Default `/kelid/challenge`. */
  readonly path?: string;
  /** Trust `X-Forwarded-For` (see `clientIp`). Default false. */
  readonly trustProxy?: boolean;
}

/**
 * Express middleware that serves `POST /kelid/challenge` (and calls `next()` for everything
 * else). Mount it after `express.json()`:
 *
 *     app.use(express.json({ limit: '64kb' }));
 *     app.use(kelidExpress(gate));
 */
export function kelidExpress(
  source: Kelid | Gate,
  options: KelidExpressOptions = {},
): ExpressMiddleware {
  const path = options.path ?? '/kelid/challenge';
  return (req, res, next) => {
    const url = (req.path ?? req.url ?? '').split('?')[0];
    if (req.method !== 'POST' || url !== path) return next();
    handleChallengeRequest(
      source,
      req.body,
      { ip: clientIp(req, options), userAgent: userAgentOf(req) },
      options,
    ).then((result) => {
      res
        .status(result.status)
        .set({ ...result.headers })
        .json(result.body);
    }, next);
  };
}

export interface KelidGateMiddlewareOptions {
  readonly gate: Gate;
  readonly action: string;
  /** Account / subject of the request, e.g. `(req) => ({ account: req.body.email })`. */
  readonly keys?: (req: ExpressRequest) => Omit<RiskKeys, 'ip'>;
  /** Where the browser's solution and signals are in the request. Default: `req.body.kelid` and `req.body.kelidSignals`. */
  readonly solution?: (req: ExpressRequest) => unknown;
  readonly signals?: (req: ExpressRequest) => ClientSignals | undefined;
  readonly cost?: number | ((req: ExpressRequest) => number);
  readonly minLevel?: GateRequest['minLevel'];
  readonly trustProxy?: boolean;
  /**
   * Report the outcome automatically from the response status: 2xx/3xx = success, 401/403/422 =
   * failure, any other status (400, 404, 409, 429, 5xx) reports nothing. Off by default; call `gate.recordOutcome` yourself when "failure" is business logic
   * (a wrong password is a 200 or 401 depending on your API).
   */
  readonly recordOutcome?: boolean;
}

/**
 * Route middleware: enforces the risk gate before the handler runs. On success it sets
 * `req.kelid` (the gate result); when a challenge is required it answers 403
 * `{ error: 'challenge_required', level, action, reason? }`, when blocked 429 with `Retry-After`.
 *
 *     app.post('/login', kelidGate({ gate, action: 'login', keys: (req) => ({ account: req.body.user }) }), handler);
 */
export function kelidGate(options: KelidGateMiddlewareOptions): ExpressMiddleware {
  return (req, res, next) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const request: GateRequest = {
      action: options.action,
      keys: { ip: clientIp(req, options), ...options.keys?.(req) },
      signals: options.signals?.(req) ?? parseSignals(body.kelidSignals),
      userAgent: userAgentOf(req),
      solution: options.solution ? options.solution(req) : body.kelid,
      cost: typeof options.cost === 'function' ? options.cost(req) : options.cost,
      ...(options.minLevel !== undefined && { minLevel: options.minLevel }),
    };
    options.gate.enforce(request).then(
      (result) => {
        req.kelid = result;
        if (options.recordOutcome === true) {
          (res as unknown as { on?(event: string, fn: () => void): void }).on?.('finish', () => {
            const status = (res as unknown as { statusCode?: number }).statusCode ?? 200;
            const outcome = outcomeOfStatus(status);
            if (outcome !== undefined) void options.gate.recordOutcome(request, outcome);
          });
        }
        next();
      },
      (error: unknown) => {
        const response = errorResponse(error);
        if (response.status === 500) return next(error);
        res
          .status(response.status)
          .set({ ...response.headers })
          .json(response.body);
      },
    );
  };
}
