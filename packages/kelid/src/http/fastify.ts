import type { Gate, GateRequest, GateResult } from '../gate.js';
import type { Kelid } from '../kelid.js';
import type { ClientSignals, RiskKeys } from '../risk.js';
import {
  type ChallengeHandlerOptions,
  clientIp,
  errorResponse,
  handleChallengeRequest,
  parseSignals,
  type RequestLike,
  userAgentOf,
} from './common.js';

/** The slice of Fastify the helpers use (no dependency on fastify types). */
export interface FastifyRequestLike extends RequestLike {
  body?: unknown;
  kelid?: GateResult;
}
export interface FastifyReplyLike {
  status(code: number): FastifyReplyLike;
  headers(headers: Record<string, string>): FastifyReplyLike;
  send(body?: unknown): unknown;
}
export interface FastifyInstanceLike {
  post(
    path: string,
    handler: (request: FastifyRequestLike, reply: FastifyReplyLike) => Promise<unknown>,
  ): unknown;
}

export interface KelidFastifyOptions extends ChallengeHandlerOptions {
  readonly kelid: Kelid | Gate;
  readonly path?: string;
  readonly trustProxy?: boolean;
}

/**
 * Fastify plugin serving `POST /kelid/challenge`:
 *
 *     await app.register(kelidFastify, { kelid: gate });
 */
export function kelidFastify(
  instance: FastifyInstanceLike,
  options: KelidFastifyOptions,
  done?: (error?: Error) => void,
): void {
  instance.post(options.path ?? '/kelid/challenge', async (request, reply) => {
    const result = await handleChallengeRequest(
      options.kelid,
      request.body,
      { ip: clientIp(request, options), userAgent: userAgentOf(request) },
      options,
    );
    return reply
      .status(result.status)
      .headers({ ...result.headers })
      .send(result.body);
  });
  done?.();
}
// Plugin metadata so Fastify does not encapsulate the route away from the parent scope.
(kelidFastify as unknown as Record<symbol, unknown>)[Symbol.for('skip-override')] = true;

export interface KelidFastifyGateOptions {
  readonly gate: Gate;
  readonly action: string;
  readonly keys?: (request: FastifyRequestLike) => Omit<RiskKeys, 'ip'>;
  readonly solution?: (request: FastifyRequestLike) => unknown;
  readonly signals?: (request: FastifyRequestLike) => ClientSignals | undefined;
  readonly cost?: number | ((request: FastifyRequestLike) => number);
  readonly minLevel?: GateRequest['minLevel'];
  readonly trustProxy?: boolean;
}

/**
 * A `preHandler` hook that enforces the gate (see `kelidGate` for Express):
 *
 *     app.post('/login', { preHandler: kelidFastifyGate({ gate, action: 'login' }) }, handler);
 */
export function kelidFastifyGate(
  options: KelidFastifyGateOptions,
): (request: FastifyRequestLike, reply: FastifyReplyLike) => Promise<void> {
  return async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    try {
      request.kelid = await options.gate.enforce({
        action: options.action,
        keys: { ip: clientIp(request, options), ...options.keys?.(request) },
        signals: options.signals?.(request) ?? parseSignals(body.kelidSignals),
        userAgent: userAgentOf(request),
        solution: options.solution ? options.solution(request) : body.kelid,
        cost: typeof options.cost === 'function' ? options.cost(request) : options.cost,
        ...(options.minLevel !== undefined && { minLevel: options.minLevel }),
      });
    } catch (error) {
      const response = errorResponse(error);
      if (response.status === 500) throw error;
      await reply
        .status(response.status)
        .headers({ ...response.headers })
        .send(response.body);
    }
  };
}
