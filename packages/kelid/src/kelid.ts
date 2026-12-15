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
  CHECKBOX_BOX_LIMITS,
  DEFAULT_KELID_TYPES,
  KELID_TYPES,
  KelidError,
  type KelidChallenge,
  type KelidLevel,
  type KelidSolution,
  type KelidType,
  type KelidVerdict,
  LEVEL_RANK,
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
        | 'trace'
        /** Checkbox only: valid but doubtful, the caller should ask for a puzzle. */
        | 'escalate';
      /** Present for `trace` and `escalate`: which check fired (logs only). */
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
   * Opt-in "I'm not a robot" checkbox level (needs proof of work). `true` for the defaults or
   * `{ minElapsedMs }`: a box activated sooner than that (default 400) after it was shown is
   * answered with `escalate` instead of a pass.
   */
  readonly checkbox?: boolean | { readonly minElapsedMs?: number };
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
  /**
   * `captcha` (default): a puzzle and proof of work. `pow`: proof of work only (needs `pow`
   * enabled). `checkbox`: proof of work and a click (needs the `checkbox` option).
   */
  readonly level?: KelidLevel;
  /**
   * Checkbox only: soft context parts (e.g. network prefix, user agent; an empty part is
   * "unknown" and not compared). A solution sent with another value for a known part is answered
   * with `escalate` (not refused): the network may have changed legitimately.
   */
  readonly softContext?: readonly string[];
  /** Request an accessible non-visual text/spoken challenge (requires `accessible: true` in `createKelid`). */
  readonly accessible?: boolean;
  /** Override proof-of-work difficulty for this challenge (e.g. scaled up under attack). */
  readonly powDifficulty?: number;
}

export interface VerifyContext {
  readonly action: string;
  readonly bindTo?: string;
  /**
   * The level the caller requires (default `captcha`). A solved higher level satisfies a lower
   * requirement (a puzzle satisfies `checkbox` and `pow`), never the other way round.
   */
  readonly required?: KelidLevel;
  /** Must equal the `softContext` of the challenge (checkbox), otherwise the verdict is `escalate`. */
  readonly softContext?: readonly string[];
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
  /** Is the opt-in checkbox level enabled? */
  readonly checkboxEnabled: boolean;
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
  /** Checkbox: hash of the soft context at issue (absent for older records). */
  readonly soft?: readonly (string | null)[] | null;
}

const LAST_FAILED_TTL_SECONDS = 600;
const TRACE_REPLAY_TTL_SECONDS = 600;
const ID_PATTERN = /^[0-9a-f]{32}$/;
/** A checkbox view time may exceed the server's own measurement by this much (rounding, clocks). */
const CHECKBOX_CLAIM_SLACK_MS = 1000;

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
  if (!Number.isFinite(minSolveMs) || minSolveMs < 0) {
    throw new KelidError('minSolveMs must be a finite number, not negative', 'config');
  }
  const checkboxEnabled = options.checkbox !== undefined && options.checkbox !== false;
  const minCheckboxMs =
    typeof options.checkbox === 'object' ? (options.checkbox.minElapsedMs ?? 400) : 400;
  if (!Number.isFinite(minCheckboxMs) || minCheckboxMs < 0 || minCheckboxMs > ttl * 1000) {
    throw new KelidError(
      'checkbox.minElapsedMs must be between 0 and the challenge lifetime',
      'config',
    );
  }
  const powMax = options.pow === false ? undefined : (options.pow?.difficulty ?? 100_000);
  if (powMax !== undefined && (!Number.isInteger(powMax) || powMax < 1 || powMax > 50_000_000)) {
    throw new KelidError('pow.difficulty must be an integer between 1 and 50 000 000', 'config');
  }
  if (checkboxEnabled && options.pow === false) {
    throw new KelidError('The checkbox level needs proof of work to be enabled', 'config');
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
  const softKey = (value: string): string =>
    createHash('sha256').update(`soft.${value}`).digest('hex').slice(0, 32);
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
    if (level === 'checkbox' && !checkboxEnabled) {
      throw new KelidError('The checkbox level is not enabled', 'config');
    }
    const accessible = request.accessible === true && level === 'captcha';
    if (request.accessible === true && options.accessible !== true) {
      throw new KelidError('Accessible challenges are disabled', 'config');
    }
    let puzzle: GeneratedPuzzle | undefined;
    let accessibleChallenge: { readonly prompt: string; readonly expected: string } | undefined;
    if (level === 'captcha') {
      if (accessible) {
        // English only, whatever `locale` is (it is read aloud; see generateAccessibleChallenge).
        accessibleChallenge = generateAccessibleChallenge();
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
      soft:
        level === 'checkbox' && request.softContext !== undefined
          ? request.softContext.slice(0, 8).map((part) => (part === '' ? null : softKey(part)))
          : null,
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
    // A higher level satisfies a lower requirement (a puzzle satisfies a checkbox or pow
    // requirement); a lower one never satisfies a higher requirement.
    const required = context.required ?? 'captcha';
    // Own keys only: a corrupted level such as "constructor" must never pass as a known one.
    if (typeof stored.level !== 'string' || !Object.hasOwn(LEVEL_RANK, stored.level)) {
      return { outcome: 'tampered' };
    }
    if (LEVEL_RANK[stored.level] < LEVEL_RANK[required]) return { outcome: 'level' };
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
    if (stored.level === 'checkbox' && required === 'checkbox') {
      return judgeCheckbox(stored, solution, context);
    }
    if (stored.level === 'pow' || stored.level === 'checkbox' || answer === null) {
      return { outcome: 'ok' };
    }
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
          input: solution.input === 'keyboard' ? 'keyboard' : 'pointer',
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

  /**
   * The checkbox. Impossible claims are refused (`wrong`, `malformed`); anything merely doubtful
   * (too quick, a pointer approach that does not look like a hand, another network) is `escalate`:
   * the caller then asks for a puzzle instead of failing a possibly real person.
   */
  function judgeCheckbox(
    stored: StoredChallenge,
    solution: KelidSolution,
    context: VerifyContext,
  ): { outcome: Outcome; finding?: string } {
    const { click, box, elapsedMs, input } = solution;
    if (
      (solution.type !== undefined && solution.type !== 'checkbox') ||
      click === undefined ||
      box === undefined ||
      elapsedMs === undefined ||
      input === undefined
    ) {
      return { outcome: 'malformed' };
    }
    // The click is on the box, and the box was not on screen for longer than the challenge lives
    // nor longer than the server itself measured since issue.
    if (click.x < 0 || click.y < 0 || click.x > box.width || click.y > box.height) {
      return { outcome: 'wrong' };
    }
    const sinceIssue = clock() - stored.issuedAtMs;
    if (elapsedMs > ttl * 1000 || elapsedMs > sinceIssue + CHECKBOX_CLAIM_SLACK_MS) {
      return { outcome: 'wrong' };
    }
    if (elapsedMs < minCheckboxMs || sinceIssue < minCheckboxMs) {
      return { outcome: 'escalate', finding: 'too-fast' };
    }
    if (traceLimits !== undefined) {
      const finding = checkTrace(
        { type: 'checkbox', input, trace: solution.trace, click, elapsedMs },
        traceLimits,
      );
      if (finding !== null) return { outcome: 'escalate', finding };
    }
    const known = stored.soft ?? [];
    for (let index = 0; index < known.length; index += 1) {
      const expected = known[index];
      const now = context.softContext?.[index];
      if (
        expected !== null &&
        expected !== undefined &&
        (now === undefined || !safeEqual(expected, softKey(now)))
      ) {
        return { outcome: 'escalate', finding: 'context' };
      }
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
      const parsed: unknown = JSON.parse(found);
      // Anything but a JSON object (null, a number, an array) is a corrupted record.
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new TypeError('not an object');
      }
      stored = parsed as StoredChallenge;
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
    // The same for the approach trace of a checkbox, also when it was only doubtful: a recorded
    // trace is burned by its first use.
    if (
      (verdict.outcome === 'ok' || verdict.outcome === 'escalate') &&
      detectTraceReplay &&
      stored.level === 'checkbox' &&
      (context.required ?? 'captcha') === 'checkbox' &&
      solution.input === 'pointer' &&
      solution.trace !== undefined &&
      solution.trace.length >= 8
    ) {
      const fresh = await store.set(
        `trace:${traceFingerprint(solution.trace)}`,
        '1',
        TRACE_REPLAY_TTL_SECONDS,
        { nx: true },
      );
      if (!fresh) verdict = { outcome: 'trace', finding: 'replayed-trace' };
    }
    emit({
      event: 'verify',
      type,
      outcome: verdict.outcome,
      ...(verdict.finding !== undefined && { finding: verdict.finding }),
    });
    if (verdict.outcome === 'escalate') return { ok: false, reason: 'escalate' };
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
        stored.level === 'checkbox' ? solution.input : undefined,
      ),
    };
  }

  return {
    challenge,
    verify,
    ttlSeconds: ttl,
    powEnabled: powMax !== undefined,
    powDifficulty: powMax,
    checkboxEnabled,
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
  let type: KelidType | 'checkbox' | undefined;
  if (body.type !== undefined) {
    if (
      body.type !== 'checkbox' &&
      (typeof body.type !== 'string' || !KELID_TYPES.includes(body.type as KelidType))
    ) {
      return undefined;
    }
    type = body.type as KelidType | 'checkbox';
  }
  let input: KelidSolution['input'];
  if (body.input !== undefined) {
    if (body.input !== 'pointer' && body.input !== 'keyboard' && body.input !== 'touch') {
      return undefined;
    }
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
  let click: { x: number; y: number } | undefined;
  if (body.click !== undefined) {
    const c = body.click as Record<string, unknown> | null;
    const cx = coordinate(c?.x);
    const cy = coordinate(c?.y);
    if (typeof c !== 'object' || c === null || Array.isArray(c) || cx == null || cy == null) {
      return undefined;
    }
    click = { x: cx, y: cy };
  }
  let box: { width: number; height: number } | undefined;
  if (body.box !== undefined) {
    const b = body.box as Record<string, unknown> | null;
    if (typeof b !== 'object' || b === null || Array.isArray(b)) return undefined;
    const { min, max } = CHECKBOX_BOX_LIMITS;
    if (
      !finite(b.width) ||
      !finite(b.height) ||
      b.width < min ||
      b.width > max ||
      b.height < min ||
      b.height > max
    ) {
      return undefined;
    }
    box = { width: b.width, height: b.height };
  }
  let elapsedMs: number | undefined;
  if (body.elapsedMs !== undefined) {
    if (!finite(body.elapsedMs) || body.elapsedMs < 0 || body.elapsedMs > 3_600_000) {
      return undefined;
    }
    elapsedMs = body.elapsedMs;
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
    click,
    box,
    elapsedMs,
  };
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
