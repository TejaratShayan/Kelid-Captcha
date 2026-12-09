import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { checkPow, POW_ALGORITHM, powDigest } from './pow.js';
import { generateAccessibleChallenge } from './puzzle/accessible.js';
import { isPuzzleAnswerCorrect } from './puzzle/answer-check.js';
import type { PromptLocale } from './puzzle/icons.js';
import { toDataUrl } from './puzzle/png.js';
import type { Painter } from './puzzle/families.js';
import { PuzzleGenerator, type PuzzleRenderer } from './puzzle/puzzle-generator.js';
import { defaultStyleSecret, deriveStyle, type StyleProfile } from './puzzle/style.js';
import { checkTrace, TRACE_LIMITS, type TraceLimits } from './puzzle/trace-check.js';
import type { GeneratedPuzzle, PuzzleAnswer } from './puzzle/types.js';
import type { KelidStore } from './store.js';
import {
  DEFAULT_KELID_TYPES,
  KELID_TYPES,
  KelidError,
  type KelidChallenge,
  type KelidLevel,
  type KelidSolution,
  type KelidType,
  type KelidVerdict,
  MAX_TAPS,
  MAX_TRACE_SAMPLES,
  mintProof,
} from './types.js';

/** What happened, for metrics and logs. Never contains the answer or a user identifier. */
export type KelidEvent =
  | { readonly event: 'challenge'; readonly type: KelidType | 'accessible' | 'none' }
  | {
      readonly event: 'verify';
      readonly type: KelidType | 'accessible' | 'none';
      /** `unknown`: no such challenge (expired, used or never issued). Others: why it failed. */
      readonly outcome:
        | 'ok'
        | 'unknown'
        | 'mismatch'
        | 'malformed'
        | 'level'
        | 'tampered'
        | 'pow'
        | 'wrong'
        | 'too-fast'
        | 'trace';
      /** Present for `trace`: which check of the motion analysis fired (logs only). */
      readonly finding?: string;
    };

export interface KelidOptions {
  /** Signs challenges and protects the stored answers. At least 16 characters, keep it private. */
  readonly secret: string | Buffer;
  readonly store: KelidStore;
  /** Lifetime of a challenge. Default 120 seconds. */
  readonly ttlSeconds?: number;
  /** Puzzle types in rotation. Default all six. */
  readonly types?: readonly KelidType[];
  /** Language of the prompt drawn into the `icons` picture: `en` (default) or `fa`. */
  readonly locale?: PromptLocale;
  /**
   * Opt-in non-visual text/spoken challenge for screen-reader and low-vision users (WCAG).
   * Default `false`: only enable if you accept that non-visual text prompts are easier for LLM
   * solvers and rely primarily on PoW, rate limiting, and risk scoring.
   */
  readonly accessible?: boolean;
  /**
   * Per-deployment style secret that tunes the look of the pictures (palettes, scene mix, grain,
   * glyph set). Default: derived from `secret`. Set it explicitly to rotate the look without
   * invalidating anything else.
   */
  readonly styleSecret?: string;
  /** Proof of work. `difficulty` is the largest secret number (expected work: half of it). `false` switches it off. */
  readonly pow?: false | { readonly difficulty?: number };
  /** Motion check; on by default. `false` switches it off, `limits` tunes rules, `detectReplay` (default true) blocks replayed pointer traces. */
  readonly trace?:
    false | { readonly limits?: Partial<TraceLimits>; readonly detectReplay?: boolean };
  /** An answer sooner than this after issue is a script. Default 800. */
  readonly minSolveMs?: number;
  /**
   * Puzzle drawing options: concurrency, queue limit, optional `worker_threads` pool, and easy
   * visual overrides (`styleOverrides`, custom `painters`, or per-type custom `renderers`).
   */
  readonly generator?: {
    readonly concurrency?: number;
    readonly maxPending?: number;
    readonly workers?: number;
    readonly styleOverrides?: Partial<StyleProfile>;
    readonly painters?: readonly Painter[];
    readonly replacePainters?: boolean;
    readonly renderers?: Partial<Record<KelidType, PuzzleRenderer>>;
  };
  /** Clock in milliseconds (tests). */
  readonly clock?: () => number;
  /** Observability hook; exceptions in it are swallowed. */
  readonly onEvent?: (event: KelidEvent) => void;
  /** Test seam: replaces the drawing with a puzzle of a known answer. */
  readonly puzzleSource?: (type: KelidType) => Promise<GeneratedPuzzle>;
}

export interface ChallengeRequest {
  /** What the challenge is for ("sign-in", "contact-form"). A solution only verifies for the same action. */
  readonly action: string;
  /** Optional binding (device id, session id, IP): a solution only verifies with the same value. */
  readonly bindTo?: string;
  /** The type the user is leaving ("another puzzle"): the next one is of another type. */
  readonly avoid?: KelidType;
  /** Force a type (tests, demos). */
  readonly type?: KelidType;
  /** `captcha` (default): a puzzle and proof of work. `pow`: proof of work only (needs `pow` enabled). */
  readonly level?: KelidLevel;
  /** Request an accessible non-visual text/spoken challenge (requires `accessible: true` in `createKelid`). */
  readonly accessible?: boolean;
  /** Override proof-of-work difficulty for this challenge (e.g. scaled up under attack). */
  readonly powDifficulty?: number;
}

export interface VerifyContext {
  readonly action: string;
  readonly bindTo?: string;
  /** The level the caller requires (default `captcha`); a `pow` challenge never satisfies `captcha`. */
  readonly required?: KelidLevel;
}

export interface Kelid {
  /** Draws a puzzle and returns the part of it that is safe to send to the browser. */
  challenge(request: ChallengeRequest): Promise<KelidChallenge>;
  /**
   * Judges a solution. Consumes the challenge whatever the outcome (single use, atomic), so a
   * wrong answer burns it and parallel submissions of one solution yield at most one `ok`.
   * Throws only for infrastructure failures (the store being down).
   */
  verify(solution: unknown, context: VerifyContext): Promise<KelidVerdict>;
  /** The effective options, for the HTTP helpers. */
  readonly ttlSeconds: number;
  /** Is proof of work switched on (the `pow` level exists only then)? */
  readonly powEnabled: boolean;
  /** Configured default PoW difficulty (`undefined` when PoW is disabled). */
  readonly powDifficulty: number | undefined;
  /** Is the opt-in accessible non-visual challenge mode enabled? */
  readonly accessibleEnabled: boolean;
  /** The look of this installation (see `deriveStyle`). */
  readonly style: StyleProfile;
  /** Releases any background puzzle worker threads (optional cleanup on shutdown). */
  close(): Promise<void>;
}

/** What is kept per challenge. The answer is protected by `puzzleMac` against store tampering. */
interface StoredChallenge {
  readonly action: string;
  readonly bind: string;
  readonly level: KelidLevel;
  readonly pow: { salt: string; challenge: string; maxNumber: number; signature: string } | null;
  readonly issuedAtMs: number;
  readonly puzzle: PuzzleAnswer | null;
  readonly puzzleMac: string | null;
}

const LAST_FAILED_TTL_SECONDS = 600;
const TRACE_REPLAY_TTL_SECONDS = 600;
const ID_PATTERN = /^[0-9a-f]{32}$/;

/**
 * Hashes the relative `(dt, dx, dy)` deltas of a trace to detect replays: deltas make a copy shifted
 * to another start time or place match. Limit: any per-sample noise yields a new fingerprint (and
 * quantising does not help: with ~40 deltas almost every noisy copy crosses some bucket edge), so a
 * jittered replay is not caught here; attempt caps, PoW and rate limits bound that case.
 */
function traceFingerprint(trace: readonly { t: number; x: number; y: number }[]): string {
  const deltas: string[] = [];
  for (let i = 1; i < trace.length; i += 1) {
    const a = trace[i - 1]!;
    const b = trace[i]!;
    deltas.push(`${b.t - a.t},${Math.round(b.x - a.x)},${Math.round(b.y - a.y)}`);
  }
  return createHash('sha256').update(deltas.join(';')).digest('hex').slice(0, 32);
}

export function createKelid(options: KelidOptions): Kelid {
  const secret = Buffer.from(options.secret);
  if (secret.length < 16) throw new KelidError('secret must be at least 16 characters', 'config');
  const ttl = options.ttlSeconds ?? 120;
  if (!Number.isFinite(ttl) || ttl < 10 || ttl > 3600) {
    throw new KelidError('ttlSeconds must be between 10 and 3600', 'config');
  }
  const types = options.types ?? DEFAULT_KELID_TYPES;
  if (types.length === 0 || types.some((type) => !KELID_TYPES.includes(type))) {
    throw new KelidError('types must be a non-empty subset of the puzzle types', 'config');
  }
  const store = options.store;
  const clock = options.clock ?? Date.now;
  const minSolveMs = options.minSolveMs ?? 800;
  const powMax = options.pow === false ? undefined : (options.pow?.difficulty ?? 100_000);
  if (powMax !== undefined && (!Number.isInteger(powMax) || powMax < 1 || powMax > 50_000_000)) {
    throw new KelidError('pow.difficulty must be an integer between 1 and 50 000 000', 'config');
  }
  const traceLimits: TraceLimits | undefined =
    options.trace === false ? undefined : { ...TRACE_LIMITS, ...options.trace?.limits };
  const detectTraceReplay = options.trace !== false && options.trace?.detectReplay !== false;
  const derivedStyle = deriveStyle(
    options.styleSecret ?? defaultStyleSecret(secret.toString('utf8')),
  );
  const style: StyleProfile =
    options.generator?.styleOverrides !== undefined
      ? {
          ...derivedStyle,
          ...options.generator.styleOverrides,
          familyWeights: {
            ...derivedStyle.familyWeights,
            ...options.generator.styleOverrides.familyWeights,
          },
          glyphShadow: {
            ...derivedStyle.glyphShadow,
            ...options.generator.styleOverrides.glyphShadow,
          },
        }
      : derivedStyle;
  const generator = new PuzzleGenerator({
    ...(options.generator?.concurrency !== undefined && {
      concurrency: options.generator.concurrency,
    }),
    maxPending: options.generator?.maxPending ?? 24,
    ...(options.generator?.workers !== undefined && { workers: options.generator.workers }),
    ...(options.generator?.painters !== undefined && { painters: options.generator.painters }),
    ...(options.generator?.replacePainters !== undefined && {
      replacePainters: options.generator.replacePainters,
    }),
    ...(options.generator?.renderers !== undefined && { renderers: options.generator.renderers }),
    style,
    locale: options.locale ?? 'en',
  });
  const source = options.puzzleSource ?? ((type: KelidType) => generator.generate(type));

  const emit = (event: KelidEvent): void => {
    try {
      options.onEvent?.(event);
    } catch {
      // An observer must never break verification.
    }
  };
  const hmac = (data: string): string => createHmac('sha256', secret).update(data).digest('hex');
  const bindKey = (bindTo: string | undefined): string =>
    bindTo === undefined ? '-' : createHash('sha256').update(bindTo).digest('hex').slice(0, 32);
  const powSignature = (salt: string, challenge: string, maxNumber: number): string =>
    hmac(`${POW_ALGORITHM}.${salt}.${challenge}.${maxNumber}`);
  const puzzleMac = (id: string, answer: PuzzleAnswer): string =>
    hmac(`puzzle.${id}.${JSON.stringify(answer)}`);

  async function pickType(request: ChallengeRequest, bind: string): Promise<KelidType> {
    if (request.type !== undefined) return request.type;
    // Never the type just left ("another puzzle") nor the one just failed.
    const last = bind === '-' ? null : await store.get(`last:${bind}`);
    const excluded = new Set<string>([request.avoid ?? '', last ?? '']);
    const options = types.filter((type) => !excluded.has(type));
    const pool = options.length > 0 ? options : types;
    return pool[randomInt(0, pool.length)] as KelidType;
  }

  async function challenge(request: ChallengeRequest): Promise<KelidChallenge> {
    if (
      typeof request.action !== 'string' ||
      request.action === '' ||
      request.action.length > 128
    ) {
      throw new KelidError('action must be a non-empty string of at most 128 characters', 'config');
    }
    const bind = bindKey(request.bindTo);
    const id = randomBytes(16).toString('hex');
    const issuedAtMs = clock();
    const expiresAtSeconds = Math.floor(issuedAtMs / 1000) + ttl;

    let pow: StoredChallenge['pow'] = null;
    const effectivePowMax =
      powMax === undefined
        ? undefined
        : request.powDifficulty !== undefined &&
            Number.isInteger(request.powDifficulty) &&
            request.powDifficulty >= 1
          ? Math.min(50_000_000, request.powDifficulty)
          : powMax;
    if (effectivePowMax !== undefined) {
      const salt = `${id}.${expiresAtSeconds}.${randomBytes(8).toString('hex')}`;
      const number = randomInt(0, effectivePowMax + 1);
      const digest = powDigest(salt, number);
      pow = {
        salt,
        challenge: digest,
        maxNumber: effectivePowMax,
        signature: powSignature(salt, digest, effectivePowMax),
      };
    }

    const level = request.level ?? 'captcha';
    if (level === 'pow' && powMax === undefined) {
      throw new KelidError('The pow level needs proof of work to be enabled', 'config');
    }
    const accessible = request.accessible === true && level === 'captcha';
    if (request.accessible === true && options.accessible !== true) {
      throw new KelidError('Accessible challenges are disabled', 'config');
    }
    let puzzle: GeneratedPuzzle | undefined;
    let accessibleChallenge: { readonly prompt: string; readonly expected: string } | undefined;
    if (level === 'captcha') {
      if (accessible) {
        accessibleChallenge = generateAccessibleChallenge(options.locale ?? 'en');
      } else {
        puzzle = await source(await pickType(request, bind));
      }
    }
    const storedAnswer: PuzzleAnswer | null =
      accessibleChallenge !== undefined
        ? { kind: 'accessible', expected: accessibleChallenge.expected }
        : (puzzle?.answer ?? null);
    const stored: StoredChallenge = {
      action: request.action,
      bind,
      level,
      pow,
      issuedAtMs,
      puzzle: storedAnswer,
      puzzleMac: storedAnswer === null ? null : puzzleMac(id, storedAnswer),
    };
    // NX: a (practically impossible) id collision must never overwrite a pending challenge.
    if (!(await store.set(`challenge:${id}`, JSON.stringify(stored), ttl, { nx: true }))) {
      throw new KelidError('Could not store the challenge', 'store');
    }
    emit({
      event: 'challenge',
      type: accessibleChallenge !== undefined ? 'accessible' : (puzzle?.type ?? 'none'),
    });
    return {
      id,
      level,
      ...(accessibleChallenge !== undefined && {
        accessible: true as const,
        prompt: accessibleChallenge.prompt,
      }),
      ...(puzzle !== undefined && {
        type: puzzle.type,
        image: toDataUrl(puzzle.image),
        width: puzzle.width,
        height: puzzle.height,
      }),
      ...(puzzle?.piece !== undefined && { piece: toDataUrl(puzzle.piece) }),
      ...(puzzle?.pieceWidth !== undefined && { pieceWidth: puzzle.pieceWidth }),
      ...(puzzle?.pieceHeight !== undefined && { pieceHeight: puzzle.pieceHeight }),
      ...(puzzle?.count !== undefined && { count: puzzle.count }),
      ...(puzzle?.columns !== undefined && { columns: puzzle.columns }),
      ...(puzzle?.rows !== undefined && { rows: puzzle.rows }),
      ...(pow !== null && { pow: { algorithm: POW_ALGORITHM, ...pow } }),
      issuedAt: new Date(issuedAtMs).toISOString(),
      expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
    };
  }

  type Outcome = Extract<KelidEvent, { event: 'verify' }>['outcome'];

  function judge(
    stored: StoredChallenge,
    id: string,
    solution: KelidSolution,
    context: VerifyContext,
  ): { outcome: Outcome; finding?: string } {
    // A puzzle challenge satisfies a pow requirement too; a pow challenge never satisfies a puzzle.
    if (stored.level === 'pow' && (context.required ?? 'captcha') === 'captcha') {
      return { outcome: 'level' };
    }
    const answer = stored.puzzle;
    if (stored.level === 'captcha') {
      if (
        answer === null ||
        stored.puzzleMac === null ||
        !safeEqual(stored.puzzleMac, puzzleMac(id, answer))
      ) {
        return { outcome: 'tampered' };
      }
    }
    if (stored.pow !== null) {
      if (
        !safeEqual(
          stored.pow.signature,
          powSignature(stored.pow.salt, stored.pow.challenge, stored.pow.maxNumber),
        )
      ) {
        return { outcome: 'tampered' };
      }
      if (!checkPow(stored.pow, solution.powNumber)) return { outcome: 'pow' };
    }
    if (stored.level === 'pow' || answer === null) return { outcome: 'ok' };
    if (answer.kind === 'accessible') {
      if (!isPuzzleAnswerCorrect(answer, solution)) return { outcome: 'wrong' };
      if (clock() - stored.issuedAtMs < minSolveMs) return { outcome: 'too-fast' };
      return { outcome: 'ok' };
    }
    if (solution.type !== answer.kind || !isPuzzleAnswerCorrect(answer, solution)) {
      return { outcome: 'wrong' };
    }
    if (clock() - stored.issuedAtMs < minSolveMs) return { outcome: 'too-fast' };
    if (traceLimits !== undefined) {
      const finding = checkTrace(
        {
          type: answer.kind,
          input: solution.input ?? 'pointer',
          trace: solution.trace,
          x: solution.x,
          y: solution.y,
          ...(answer.kind === 'slider' && {
            piece: { size: answer.size, startX: answer.start.x, startY: answer.start.y },
          }),
          taps: solution.taps,
          // Rotate, ring and scale key traces must end on the state the answer claims.
          angle: solution.angle,
          scale: solution.scale,
        },
        traceLimits,
      );
      if (finding !== null) return { outcome: 'trace', finding };
    }
    return { outcome: 'ok' };
  }

  async function verify(raw: unknown, context: VerifyContext): Promise<KelidVerdict> {
    const solution = parseSolution(raw);
    if (solution === undefined) {
      emit({ event: 'verify', type: 'none', outcome: 'malformed' });
      return { ok: false, reason: 'invalid' };
    }
    // Atomic read-and-delete: the single-use guarantee under concurrent submissions.
    const found = await store.getDel(`challenge:${solution.id}`);
    if (found === null) {
      emit({ event: 'verify', type: 'none', outcome: 'unknown' });
      return { ok: false, reason: 'expired' };
    }
    let stored: StoredChallenge;
    try {
      stored = JSON.parse(found) as StoredChallenge;
    } catch {
      emit({ event: 'verify', type: 'none', outcome: 'tampered' });
      return { ok: false, reason: 'invalid' };
    }
    const type = stored.puzzle?.kind ?? 'none';
    // Issued for another action or binding: the answer was never judged, a fresh puzzle is the remedy.
    if (stored.action !== context.action || stored.bind !== bindKey(context.bindTo)) {
      emit({ event: 'verify', type, outcome: 'mismatch' });
      return { ok: false, reason: 'expired' };
    }
    let verdict = judge(stored, solution.id, solution, context);
    // Anti-trace-replay: reject exact reuse of a previously accepted pointer drag trace.
    if (
      verdict.outcome === 'ok' &&
      detectTraceReplay &&
      stored.puzzle !== null &&
      stored.puzzle.kind !== 'accessible' &&
      solution.trace !== undefined &&
      solution.trace.length >= (solution.input === 'keyboard' ? 3 : 8)
    ) {
      const fp = traceFingerprint(solution.trace);
      const fresh = await store.set(`trace:${fp}`, '1', TRACE_REPLAY_TTL_SECONDS, { nx: true });
      if (!fresh) {
        verdict = { outcome: 'trace', finding: 'replayed-trace' };
      }
    }
    emit({
      event: 'verify',
      type,
      outcome: verdict.outcome,
      ...(verdict.finding !== undefined && { finding: verdict.finding }),
    });
    if (verdict.outcome !== 'ok') {
      if (stored.bind !== '-' && type !== 'none' && type !== 'accessible') {
        try {
          await store.set(`last:${stored.bind}`, type, LAST_FAILED_TTL_SECONDS);
        } catch {
          // Best effort: only used to vary the next puzzle.
        }
      }
      return { ok: false, reason: 'invalid' };
    }
    const proofType = stored.puzzle?.kind === 'accessible' ? undefined : stored.puzzle?.kind;
    return {
      ok: true,
      proof: mintProof(
        stored.action,
        stored.level,
        proofType,
        context.bindTo,
        clock(),
        stored.puzzle?.kind === 'accessible',
      ),
    };
  }

  return {
    challenge,
    verify,
    ttlSeconds: ttl,
    powEnabled: powMax !== undefined,
    powDifficulty: powMax,
    accessibleEnabled: options.accessible === true,
    style,
    close: () => generator.close(),
  };
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * Validates the untrusted body of a solution (trust boundary). Returns undefined for anything
 * that does not have the documented shape and bounds.
 */
export function parseSolution(raw: unknown): KelidSolution | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const body = raw as Record<string, unknown>;
  if (typeof body.id !== 'string' || !ID_PATTERN.test(body.id)) return undefined;
  const powNumber = body.powNumber ?? 0;
  if (!Number.isInteger(powNumber) || (powNumber as number) < 0) return undefined;
  const coordinate = (value: unknown): number | undefined | null =>
    value === undefined
      ? undefined
      : finite(value) && value >= -1000 && value <= 4000
        ? value
        : null;
  const x = coordinate(body.x);
  const y = coordinate(body.y);
  if (x === null || y === null) return undefined;
  let angle: number | undefined;
  if (body.angle !== undefined) {
    if (!finite(body.angle) || Math.abs(body.angle) > 720) return undefined;
    angle = body.angle;
  }
  let scale: number | undefined;
  if (body.scale !== undefined) {
    if (!finite(body.scale) || body.scale < 0.2 || body.scale > 3) return undefined;
    scale = body.scale;
  }
  let type: KelidType | undefined;
  if (body.type !== undefined) {
    if (typeof body.type !== 'string' || !KELID_TYPES.includes(body.type as KelidType))
      return undefined;
    type = body.type as KelidType;
  }
  let input: KelidSolution['input'];
  if (body.input !== undefined) {
    if (body.input !== 'pointer' && body.input !== 'keyboard') return undefined;
    input = body.input;
  }
  let taps: { x: number; y: number }[] | undefined;
  if (body.taps !== undefined) {
    if (!Array.isArray(body.taps) || body.taps.length > MAX_TAPS) return undefined;
    taps = [];
    for (const tap of body.taps as unknown[]) {
      const t = tap as Record<string, unknown> | null;
      const tx = coordinate(t?.x);
      const ty = coordinate(t?.y);
      if (typeof tap !== 'object' || tap === null || tx == null || ty == null) return undefined;
      taps.push({ x: tx, y: ty });
    }
  }
  let trace: { t: number; x: number; y: number }[] | undefined;
  if (body.trace !== undefined) {
    if (!Array.isArray(body.trace) || body.trace.length > MAX_TRACE_SAMPLES) return undefined;
    trace = [];
    for (const sample of body.trace as unknown[]) {
      const s = sample as Record<string, unknown> | null;
      const sx = coordinate(s?.x);
      const sy = coordinate(s?.y);
      if (
        typeof sample !== 'object' ||
        sample === null ||
        !Number.isInteger(s?.t) ||
        (s?.t as number) < 0 ||
        (s?.t as number) > 3_600_000 ||
        sx == null ||
        sy == null
      ) {
        return undefined;
      }
      trace.push({ t: s?.t as number, x: sx, y: sy });
    }
  }
  let text: string | undefined;
  if (body.text !== undefined) {
    if (typeof body.text !== 'string' || body.text.length > 128) return undefined;
    text = body.text;
  }
  return {
    id: body.id,
    powNumber: powNumber as number,
    type,
    x,
    y,
    angle,
    scale,
    taps,
    text,
    input,
    trace,
  };
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
