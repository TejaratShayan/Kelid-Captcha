import type { Gate, GateRequest, GateResult } from '../gate.js';
import type { Kelid } from '../kelid.js';
import type { ClientSignals, RiskKeys } from '../risk.js';
import {
  type ChallengeHandlerOptions,
  errorResponse,
  handleChallengeRequest,
  type HandlerResponse,
  parseSignals,
} from './common.js';

export interface KelidWebOptions extends ChallengeHandlerOptions {
  /** Trust `X-Forwarded-For` (right-most entry). Enable only behind a proxy you control. Default false. */
  readonly trustProxy?: boolean;
  /** Custom IP extractor (e.g. from platform context like `connInfo.remote.address`). */
  readonly ip?: (request: Request) => string;
  /** Maximum JSON body bytes to read. Default 65 536 (64 KB). */
  readonly maxBodyBytes?: number;
}

export interface KelidWebGateOptions {
  readonly gate: Gate;
  readonly action: string;
  /** Account / subject of the request, e.g. `(body) => ({ account: String(body.email) })`. */
  readonly keys?: (body: Record<string, unknown>, request: Request) => Omit<RiskKeys, 'ip'>;
  /** Where the solution and signals live in the parsed body. Default: `body.kelid` and `body.kelidSignals`. */
  readonly solution?: (body: Record<string, unknown>, request: Request) => unknown;
  readonly signals?: (body: Record<string, unknown>, request: Request) => ClientSignals | undefined;
  readonly cost?: number | ((body: Record<string, unknown>, request: Request) => number);
  readonly minLevel?: GateRequest['minLevel'];
  readonly trustProxy?: boolean;
  readonly ip?: (request: Request) => string;
}

export type KelidWebGateOutcome =
  | { readonly ok: true; readonly result: GateResult }
  | { readonly ok: false; readonly response: Response };

/**
 * A fetch `Request` carries no client address, so without `ip` or `trustProxy` every client would
 * share one rate-limit and risk bucket (one attacker could lock everyone out). Refuse that setup.
 */
function requireIpSource(options: {
  trustProxy?: boolean;
  ip?: (request: Request) => string;
}): void {
  if (options.ip === undefined && options.trustProxy !== true) {
    throw new TypeError(
      'kelid: kelidWeb/kelidWebGate need `ip: (request) => address` or `trustProxy: true` (a fetch Request has no client address)',
    );
  }
}

function webIp(
  request: Request,
  options: { trustProxy?: boolean; ip?: (request: Request) => string },
): string {
  if (options.ip !== undefined) return options.ip(request);
  if (options.trustProxy === true) {
    const forwarded = request.headers.get('x-forwarded-for');
    const last = forwarded?.split(',').at(-1)?.trim();
    if (last !== undefined && last !== '') return last;
  }
  return 'unknown';
}

function toResponse(result: HandlerResponse): Response {
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...result.headers },
  });
}

async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new RangeError('Request body too large');
  }
  let text: string;
  if (request.body !== null && typeof request.body.getReader === 'function') {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new RangeError('Request body too large');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    text = Buffer.concat(chunks).toString('utf8');
  } else {
    text = await request.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new RangeError('Request body too large');
    }
  }
  return text === '' ? {} : JSON.parse(text);
}

/**
 * Web Standard Fetch API handler (`Request -> Promise<Response>`) for `POST /kelid/challenge`.
 * Works with Next.js App Router (`export const POST = kelidWeb(gate)`), Hono, Remix, SvelteKit,
 * Bun, and Deno with zero framework dependencies.
 */
export function kelidWeb(
  source: Kelid | Gate,
  options: KelidWebOptions = {},
): (request: Request) => Promise<Response> {
  requireIpSource(options);
  const maxBodyBytes = options.maxBodyBytes ?? 65_536;
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') {
      return toResponse({
        status: 405,
        headers: { 'Cache-Control': 'no-store', Allow: 'POST' },
        body: { error: 'method_not_allowed' },
      });
    }
    let body: unknown;
    try {
      body = await readJsonBody(request, maxBodyBytes);
    } catch (error) {
      const tooLarge = error instanceof RangeError;
      return toResponse({
        status: tooLarge ? 413 : 400,
        headers: { 'Cache-Control': 'no-store' },
        body: { error: tooLarge ? 'payload_too_large' : 'bad_request' },
      });
    }
    const result = await handleChallengeRequest(
      source,
      body,
      { ip: webIp(request, options), userAgent: request.headers.get('user-agent') ?? undefined },
      options,
    );
    return toResponse(result);
  };
}

/**
 * Web Standard gate helper for protected routes in Next.js App Router, Hono, SvelteKit, etc.:
 *
 *     const check = kelidWebGate({ gate, action: 'login', keys: (b) => ({ account: String(b.user) }) });
 *     export async function POST(request: Request) {
 *       const body = await request.json();
 *       const guard = await check(request, body);
 *       if (!guard.ok) return guard.response;
 *       // ... handle request using guard.result
 *     }
 */
export function kelidWebGate(
  options: KelidWebGateOptions,
): (request: Request, body: Record<string, unknown>) => Promise<KelidWebGateOutcome> {
  requireIpSource(options);
  return async (request, body) => {
    const requestGate: GateRequest = {
      action: options.action,
      keys: { ip: webIp(request, options), ...options.keys?.(body, request) },
      signals: options.signals?.(body, request) ?? parseSignals(body.kelidSignals),
      userAgent: request.headers.get('user-agent') ?? undefined,
      solution: options.solution ? options.solution(body, request) : body.kelid,
      cost: typeof options.cost === 'function' ? options.cost(body, request) : options.cost,
      ...(options.minLevel !== undefined && { minLevel: options.minLevel }),
    };
    try {
      const result = await options.gate.enforce(requestGate);
      return { ok: true, result };
    } catch (error) {
      const response = errorResponse(error);
      if (response.status === 500) throw error;
      return { ok: false, response: toResponse(response) };
    }
  };
}
