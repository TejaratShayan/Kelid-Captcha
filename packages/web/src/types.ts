/**
 * Wire types of the Kelid server (they mirror `KelidChallenge` and `KelidSolution` of the `@tejaratshayan/kelid`
 * package; this package has no dependency on it).
 */
export type KelidType =
  | 'slider'
  | 'rotate'
  | 'icons'
  | 'swap'
  | 'pair'
  | 'shadow'
  | 'ring'
  | 'gobang'
  | 'odd'
  | 'scale'
  | 'keypath';
export type KelidLevel = 'pow' | 'checkbox' | 'captcha';

export interface PowChallenge {
  readonly algorithm: 'SHA-256';
  readonly salt: string;
  readonly challenge: string;
  readonly maxNumber: number;
  readonly signature: string;
}

export interface KelidChallenge {
  readonly id: string;
  readonly level: KelidLevel;
  readonly type?: KelidType;
  readonly accessible?: true;
  readonly prompt?: string;
  readonly image?: string;
  readonly piece?: string;
  readonly width?: number;
  readonly height?: number;
  readonly pieceWidth?: number;
  readonly pieceHeight?: number;
  readonly count?: number;
  readonly columns?: number;
  readonly rows?: number;
  readonly pow?: PowChallenge;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export interface TraceSample {
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

/** The type-specific part of a solution, plus how it was made. */
export interface PuzzleAnswer {
  readonly type: KelidType;
  readonly x?: number;
  readonly y?: number;
  readonly angle?: number;
  readonly scale?: number;
  readonly taps?: readonly { x: number; y: number }[];
  readonly input: 'pointer' | 'keyboard';
  readonly trace: readonly TraceSample[];
}

/**
 * Answer to a checkbox challenge. `click` is relative to the box (CSS pixels); `trace` is the
 * pointer's approach inside the widget (pointer input only); `elapsedMs` is the time from the box
 * being shown to the activation.
 */
export interface CheckboxAnswer {
  readonly type: 'checkbox';
  readonly input: 'pointer' | 'keyboard' | 'touch';
  readonly click: { readonly x: number; readonly y: number };
  readonly box: { readonly width: number; readonly height: number };
  readonly elapsedMs: number;
  readonly trace?: readonly TraceSample[];
}

/** Answer to an accessible non-visual challenge. */
export interface AccessibleAnswer {
  readonly text: string;
  readonly input: 'keyboard';
}

/** What the browser sends to your server. */
export interface KelidSolution extends Partial<Omit<PuzzleAnswer, 'type' | 'input'>> {
  readonly id: string;
  readonly powNumber: number;
  readonly type?: KelidType | 'checkbox';
  readonly input?: 'pointer' | 'keyboard' | 'touch';
  readonly text?: string;
  readonly click?: CheckboxAnswer['click'];
  readonly box?: CheckboxAnswer['box'];
  readonly elapsedMs?: number;
}

/** An accessible non-visual challenge as the UI needs it. */
export interface AccessibleChallenge extends KelidChallenge {
  readonly accessible: true;
  readonly prompt: string;
  readonly deadline: number;
}

/** A puzzle challenge as the UI needs it (type and picture present). */
export interface PuzzleChallenge extends KelidChallenge {
  readonly type: KelidType;
  readonly image: string;
  readonly width: number;
  readonly height: number;
  /** Local `Date.now()` after which the server no longer accepts this challenge. */
  readonly deadline: number;
}

/** Client hints for the server's risk scoring (see `ClientSignals` in the `@tejaratshayan/kelid` package). */
export interface ClientSignals {
  readonly deviceId: string;
  readonly fillTimeMs: number;
  readonly webdriver: boolean;
  readonly untrusted?: boolean;
  /** True when stealth/headless environment anomalies were detected (e.g. own-property webdriver override, zero outer viewport). */
  readonly tampered?: boolean;
  /** True when activated while the document was hidden (`document.visibilityState === 'hidden'`). */
  readonly hidden?: boolean;
  readonly jsOk: true;
}
