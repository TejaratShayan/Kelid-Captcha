import { collectSignals } from './signals.js';
import { solvePow } from './pow.js';
import type {
  AccessibleAnswer,
  AccessibleChallenge,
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
    answer?: PuzzleAnswer | AccessibleAnswer,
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
        const challenge = (await response.json()) as KelidChallenge;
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
/** True for a challenge that carries a puzzle (level `captcha`). */
export function isPuzzle(
  challenge: KelidChallenge & { deadline?: number },
): challenge is PuzzleChallenge {
  return (
    challenge.type !== undefined && challenge.image !== undefined && challenge.width !== undefined
  );
}

/** True for an accessible non-visual challenge. */
export function isAccessible(
  challenge: KelidChallenge & { deadline?: number },
): challenge is AccessibleChallenge {
  return challenge.accessible === true && typeof challenge.prompt === 'string';
}
