/** All 11 built-in puzzle types. */
export const KELID_TYPES = [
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
] as const;
export type KelidType = (typeof KELID_TYPES)[number];

/**
 * Types used when `types` is not set: every built-in type except `scale`. A scale answer is one
 * number, so a blind guess hits about 10% of the time whatever the tolerance; opt in with
 * `types` only together with tight attempt limits.
 */
export const DEFAULT_KELID_TYPES: readonly KelidType[] = KELID_TYPES.filter(
  (type) => type !== 'scale',
);

/**
 * What a challenge asks for: proof of work only, an "I'm not a robot" checkbox (proof of work plus
 * a click that is checked server side; opt-in, see `KelidOptions.checkbox`), or a puzzle (and
 * proof of work).
 */
export const KELID_LEVELS = ['pow', 'checkbox', 'captcha'] as const;
export type KelidLevel = (typeof KELID_LEVELS)[number];

/** Rank of a level: a solved higher level satisfies a lower requirement, never the other way round. */
export const LEVEL_RANK: Record<KelidLevel, number> = { pow: 0, checkbox: 1, captcha: 2 };

/** Why a solution was refused. `expired`: it was never judged; `invalid`: it was judged and failed. */
export const KELID_FAILURE_REASONS = ['expired', 'invalid'] as const;
export type KelidFailureReason = (typeof KELID_FAILURE_REASONS)[number];

/** Most samples of one interaction trace and most taps of one answer. */
export const MAX_TRACE_SAMPLES = 400;
export const MAX_TAPS = 6;

/**
 * One pointer (or key) sample: `t` is milliseconds since the first sample, `x` and `y` are in
 * image pixels (the natural size of the picture, whatever size it is displayed at).
 */
export interface TraceSample {
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

/** How the puzzle (or checkbox) was operated. `touch` is only meaningful for the checkbox. */
export type KelidInput = 'pointer' | 'keyboard' | 'touch';

/** Largest and smallest edge (CSS pixels) of the checkbox the browser may report. */
export const CHECKBOX_BOX_LIMITS = { min: 8, max: 600 } as const;

/**
 * The answer to a challenge, as the browser sends it to your server. `type` and the matching
 * payload are required: `x`/`y` (slider: top-left corner of the piece where it was dropped),
 * `angle` (rotate: clockwise degrees applied), `taps` (icons: in tap order; swap, pair, shadow:
 * the two points, from then to). `trace` is the interaction the answer came from.
 */
export interface KelidSolution {
  readonly id: string;
  /** Result of the proof-of-work search (0 when proof of work is switched off). */
  readonly powNumber: number;
  /** The puzzle type; `checkbox` (or absent) for the checkbox level. */
  readonly type?: KelidType | 'checkbox' | undefined;
  readonly x?: number | undefined;
  readonly y?: number | undefined;
  readonly angle?: number | undefined;
  /** Scale puzzle: multiplier applied to the piece sprite (e.g. 0.5..1.6). */
  readonly scale?: number | undefined;
  readonly taps?: readonly { x: number; y: number }[] | undefined;
  /** Accessible non-visual challenge answer (only when `accessible: true`). */
  readonly text?: string | undefined;
  readonly input?: KelidInput | undefined;
  readonly trace?: readonly TraceSample[] | undefined;
  /** Checkbox: where the box was activated, relative to its top-left corner (CSS pixels). */
  readonly click?: { readonly x: number; readonly y: number } | undefined;
  /** Checkbox: the size of the box on screen. */
  readonly box?: { readonly width: number; readonly height: number } | undefined;
  /** Checkbox: milliseconds from the box being shown to the activation. */
  readonly elapsedMs?: number | undefined;
}

/** Proof-of-work parameters of a challenge (ALTCHA-style SHA-256, see `solvePow`). */
export interface PowChallenge {
  readonly algorithm: 'SHA-256';
  readonly salt: string;
  /** Lowercase hex SHA-256 of `salt + decimal(n)`. */
  readonly challenge: string;
  /** Upper bound (inclusive) of the secret number n. */
  readonly maxNumber: number;
  /** Server HMAC over the parameters. */
  readonly signature: string;
}

/**
 * What the server sends to the browser. Pictures are `data:image/png;base64,...` URLs; nothing in
 * it reveals the answer. `width`/`height` are the natural size of `image` and the unit of every
 * answer coordinate.
 */
export interface KelidChallenge {
  readonly id: string;
  /**
   * `captcha`: a puzzle plus proof of work. `pow`: proof of work only (the invisible level the
   * risk gate asks for on a mildly suspicious request). `checkbox`: proof of work plus a click on
   * an "I'm not a robot" box. `type`, `image` and the other puzzle fields are absent for the
   * last two.
   */
  readonly level: KelidLevel;
  readonly type?: KelidType;
  /** Present and `true` when this is an opt-in accessible non-visual challenge. */
  readonly accessible?: true;
  /** Accessible challenge prompt text (screen-reader / spoken). */
  readonly prompt?: string;
  readonly image?: string;
  /** Slider only: the piece sprite, resting in a tray below the picture. */
  readonly piece?: string;
  readonly width?: number;
  readonly height?: number;
  readonly pieceWidth?: number;
  readonly pieceHeight?: number;
  /** Icons: how many taps (3-4). Swap, pair, shadow: always 2. */
  readonly count?: number;
  /** Swap only: the picture is `columns` x `rows` equal tiles. */
  readonly columns?: number;
  readonly rows?: number;
  /** Absent when proof of work is switched off. */
  readonly pow?: PowChallenge;
  /** Server clock at issue; clients measure the remaining validity as `expiresAt - issuedAt`. */
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export type KelidVerdict =
  | { readonly ok: true; readonly proof: KelidProof }
  | { readonly ok: false; readonly reason: KelidFailureReason }
  /**
   * Checkbox only: the solution was valid but doubtful, so a puzzle is the remedy, not a refusal.
   * It is not a failure (nothing is counted against the caller) and must never be shown as such.
   */
  | { readonly ok: false; readonly reason: 'escalate' };

const MINT = Symbol('kelid.proof');

/**
 * Evidence that a challenge was just verified. Only `Kelid.verify` can create one, and a
 * clearance can only be granted with one: a clearance can never be minted without a verified
 * answer.
 */
export class KelidProof {
  constructor(
    token: symbol,
    readonly action: string,
    readonly level: KelidLevel,
    readonly type: KelidType | undefined,
    readonly bindTo: string | undefined,
    readonly verifiedAt: number,
    /** True when verified via the opt-in accessible non-visual challenge (does not grant clearance). */
    readonly accessible = false,
    /** Checkbox proofs: how the box was operated. */
    readonly input?: KelidInput,
  ) {
    if (token !== MINT) throw new Error('A KelidProof can only be issued by Kelid.verify');
  }
}

/** For the library only (not exported from the package entry point). */
export function mintProof(
  action: string,
  level: KelidLevel,
  type: KelidType | undefined,
  bindTo: string | undefined,
  verifiedAt: number,
  accessible = false,
  input?: KelidInput,
): KelidProof {
  return new KelidProof(MINT, action, level, type, bindTo, verifiedAt, accessible, input);
}

/** Thrown for infrastructure and configuration problems (never for a wrong answer). */
export class KelidError extends Error {
  constructor(
    message: string,
    readonly code: 'busy' | 'config' | 'store',
    /** Seconds to wait before retrying (`busy`). */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'KelidError';
  }
}
