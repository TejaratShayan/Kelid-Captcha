import { collectSignals } from './signals.js';
import { solvePow } from './pow.js';
import type {
  AccessibleAnswer,
  AccessibleChallenge,
  CheckboxAnswer,
  KelidChallenge,
  KelidLevel,
  KelidSolution,
  KelidType,
  PuzzleAnswer,
  PuzzleChallenge,
} from './types.js';

/** The challenge endpoint refused or failed; `status` is the HTTP status (0: network). */
export class KelidRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** From `Retry-After` / the body, when the server sent one. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'KelidRequestError';
  }
}

export interface KelidClientOptions {
  /** URL of the challenge endpoint, e.g. `/kelid/challenge`. */
  readonly endpoint: string;
  /** What the challenge is for; must match the server's `action`. */
  readonly action: string;
  readonly level?: KelidLevel;
  /** Custom `fetch` (tests, auth headers). */
  readonly fetch?: typeof fetch;
  /** Request timeout. Default 10 s. */
  readonly timeoutMs?: number;
  readonly credentials?: RequestCredentials;
  readonly headers?: Record<string, string>;
}

/** Pictures are inline raster data URLs; anything else (remote URLs, `javascript:`) is refused. */
const IMAGE_URL = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const KNOWN_TYPES: ReadonlySet<string> = new Set([
  'slider',
  'rotate',
  'icons',
  'swap',
  'pair',
  'shadow',
  'ring',
  'gobang',
  'odd',
  'scale',
  'keypath',
]);
const HEX_SHA256 = /^[0-9a-f]{64}$/;

const isCount = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max;

/**
 * Trust boundary: the response of the challenge endpoint is data, never code. Anything that does
 * not have the expected shape is refused here, so the UI never builds an element, a style or a
 * request from a malformed (or tampered) body.
 */
export function parseChallenge(body: unknown): KelidChallenge {
  const bad = (): never => {
    throw new KelidRequestError('Malformed challenge response', 502);
  };
  if (typeof body !== 'object' || body === null) return bad();
  const c = body as Record<string, unknown>;
  if (typeof c.id !== 'string' || c.id === '' || c.id.length > 128) return bad();
  if (c.level !== 'pow' && c.level !== 'checkbox' && c.level !== 'captcha') return bad();
  if (typeof c.issuedAt !== 'string' || typeof c.expiresAt !== 'string') return bad();
  if (c.image !== undefined && (typeof c.image !== 'string' || !IMAGE_URL.test(c.image))) {
    return bad();
  }
  if (c.piece !== undefined && (typeof c.piece !== 'string' || !IMAGE_URL.test(c.piece))) {
    return bad();
  }
  if (c.image !== undefined) {
    if (!isCount(c.width, 4096) || !isCount(c.height, 4096)) return bad();
    if (typeof c.type !== 'string' || !KNOWN_TYPES.has(c.type)) return bad();
    for (const key of ['pieceWidth', 'pieceHeight', 'count', 'columns', 'rows'] as const) {
      if (c[key] !== undefined && !isCount(c[key], 4096)) return bad();
    }
  }
  if (c.prompt !== undefined && (typeof c.prompt !== 'string' || c.prompt.length > 1000)) {
    return bad();
  }
  // A checkbox is only proof of work and a click: no picture or puzzle fields, and the work is mandatory.
  if (c.level === 'checkbox') {
    if (c.pow === undefined) return bad();
    for (const key of ['type', 'image', 'piece', 'prompt', 'accessible', 'width', 'height']) {
      if (c[key] !== undefined) return bad();
    }
  }
  if (c.pow !== undefined) {
    const p = c.pow as Record<string, unknown> | null;
    if (
      typeof p !== 'object' ||
      p === null ||
      p.algorithm !== 'SHA-256' ||
      typeof p.salt !== 'string' ||
      typeof p.challenge !== 'string' ||
      !HEX_SHA256.test(p.challenge) ||
      typeof p.maxNumber !== 'number' ||
      !Number.isSafeInteger(p.maxNumber) ||
      p.maxNumber < 0 ||
      p.maxNumber > 100_000_000
    ) {
      return bad();
    }
  }
  return body as KelidChallenge;
}

/** The milliseconds a puzzle stays acceptable are measured from its arrival, not the device clock. */
export const EXPIRY_MARGIN_MS = 5_000;

/** Milliseconds left before the puzzle should be replaced (`Infinity` when it has no deadline). */
export function msLeft(challenge: { deadline: number }, now = Date.now()): number {
  return challenge.deadline - EXPIRY_MARGIN_MS - now;
}

export interface KelidClient {
  /**
   * Requests a challenge. Aborting `signal` cancels the request; only the caller that asked last
   * should use a response (see the sequence check in the element).
   */
  challenge(options?: {
    avoid?: KelidType;
    accessible?: boolean;
    signal?: AbortSignal;
  }): Promise<KelidChallenge & { deadline: number }>;
  /** Solves the proof of work of a challenge (in a Web Worker) and assembles the solution. */
  solve(
    challenge: KelidChallenge,
    answer?: PuzzleAnswer | AccessibleAnswer | CheckboxAnswer,
    signal?: AbortSignal,
  ): Promise<KelidSolution>;
  readonly signals: typeof collectSignals;
}

/**
 * Headless client for custom UIs: fetches challenges and builds solutions, without any DOM. You
 * render `challenge.image` (and `piece`), collect the answer in the picture's own pixels (plus
 * the interaction trace), and call `solve`.
 *
 *     const client = createKelidClient({ endpoint: '/kelid/challenge', action: 'login' });
 *     const challenge = await client.challenge();
 *     const solution = await client.solve(challenge, { type: 'rotate', angle: 120, input: 'pointer', trace });
 *     await fetch('/login', { method: 'POST', body: JSON.stringify({ ...form, kelid: solution }) });
 */
export function createKelidClient(options: KelidClientOptions): KelidClient {
  const doFetch = options.fetch ?? ((...args) => globalThis.fetch(...args));
  return {
    signals: collectSignals,

    async challenge({ avoid, accessible, signal } = {}) {
      const controller = new AbortController();
      const onAbort = (): void => controller.abort(signal?.reason);
      signal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(
        () => controller.abort(new Error('timeout')),
        options.timeoutMs ?? 10_000,
      );
      try {
        const response = await doFetch(options.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...options.headers },
          credentials: options.credentials ?? 'same-origin',
          signal: controller.signal,
          body: JSON.stringify({
            action: options.action,
            level: options.level ?? 'captcha',
            deviceId: collectSignals().deviceId,
            ...(avoid !== undefined && { avoid }),
            ...(accessible === true && { accessible: true }),
          }),
        });
        const arrived = Date.now();
        if (!response.ok) {
          const header = Number(response.headers.get('Retry-After'));
          let body: { retryAfterSeconds?: number } = {};
          try {
            body = (await response.json()) as typeof body;
          } catch {
            // Not JSON: the status says enough.
          }
          const retry = Number.isFinite(header) && header > 0 ? header : body.retryAfterSeconds;
          throw new KelidRequestError(
            `Challenge request failed (${response.status})`,
            response.status,
            retry,
          );
        }
        const challenge = parseChallenge(await response.json());
        // Remaining validity is the server's own lifetime from the moment the answer arrived.
        const lifetime = Date.parse(challenge.expiresAt) - Date.parse(challenge.issuedAt);
        return {
          ...challenge,
          deadline: arrived + (Number.isFinite(lifetime) ? lifetime : 120_000),
        };
      } catch (error) {
        if (error instanceof KelidRequestError || signal?.aborted === true) throw error;
        throw new KelidRequestError(error instanceof Error ? error.message : 'Network error', 0);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    },

    async solve(challenge, answer, signal) {
      const powNumber = challenge.pow === undefined ? 0 : await solvePow(challenge.pow, signal);
      return { id: challenge.id, powNumber, ...answer };
    },
  };
}

/** True for a challenge that carries a puzzle (level `captcha`). */
export function isPuzzle(
  challenge: KelidChallenge & { deadline?: number },
): challenge is PuzzleChallenge {
  return (
    challenge.type !== undefined && challenge.image !== undefined && challenge.width !== undefined
  );
}

/** True for the "I'm not a robot" checkbox level. */
export function isCheckbox(challenge: { level: KelidLevel }): boolean {
  return challenge.level === 'checkbox';
}

/** True for an accessible non-visual challenge. */
export function isAccessible(
  challenge: KelidChallenge & { deadline?: number },
): challenge is AccessibleChallenge {
  return challenge.accessible === true && typeof challenge.prompt === 'string';
}
