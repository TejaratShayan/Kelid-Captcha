import type { KelidType } from '../types.js';

/** What the server keeps to judge the answer. Never leaves the server. */
export type PuzzleAnswer =
  | {
      readonly kind: 'slider';
      /** Correct top-left corner of the piece sprite, in image pixels. */
      readonly x: number;
      readonly y: number;
      /** Side of the (square) piece sprite, for the trace plausibility check. */
      readonly size: number;
      /** Where the piece rests before the drag (top-left, image pixels, in the tray). */
      readonly start: { readonly x: number; readonly y: number };
      /** Accepted Euclidean distance. */
      readonly tolerance: number;
    }
  | {
      readonly kind: 'rotate';
      /** Clockwise rotation (degrees) the picture was shown with. */
      readonly shownAngle: number;
      readonly tolerance: number;
    }
  | {
      readonly kind: 'icons';
      /** Centres of the targets, in the order to tap them. */
      readonly targets: readonly { x: number; y: number }[];
      readonly tolerance: number;
    }
  | {
      readonly kind: 'swap';
      readonly columns: number;
      readonly rows: number;
      readonly tileWidth: number;
      readonly tileHeight: number;
      /** The two tiles that trade places; the user taps both, in either order. */
      readonly a: { readonly col: number; readonly row: number };
      readonly b: { readonly col: number; readonly row: number };
    }
  | {
      readonly kind: 'pair';
      /** Centres of the two identical shapes, in either order. */
      readonly targets: readonly [{ x: number; y: number }, { x: number; y: number }];
      readonly tolerance: number;
    }
  | {
      readonly kind: 'shadow';
      /** Centre of the object that fits (first tap) and of the silhouette (second tap). */
      readonly from: { readonly x: number; readonly y: number };
      readonly to: { readonly x: number; readonly y: number };
      readonly fromTolerance: number;
      readonly toTolerance: number;
    }
  | {
      readonly kind: 'ring';
      /** Clockwise rotation (degrees) the inner ring was pre-rotated by. */
      readonly shownAngle: number;
      readonly tolerance: number;
    }
  | {
      readonly kind: 'gobang';
      readonly columns: number;
      readonly rows: number;
      readonly tileWidth: number;
      readonly tileHeight: number;
      /** Move the matching piece from `from` onto the empty winning slot `to`. */
      readonly from: { readonly col: number; readonly row: number };
      readonly to: { readonly col: number; readonly row: number };
    }
  | {
      readonly kind: 'odd';
      /** Centre of the single odd shape. */
      readonly target: { readonly x: number; readonly y: number };
      readonly tolerance: number;
    }
  | {
      readonly kind: 'scale';
      /** Target scale multiplier matching the dark silhouette. */
      readonly targetScale: number;
      readonly tolerance: number;
    }
  | {
      readonly kind: 'keypath';
      /** Centre of the golden key (`from`) and the connected target (`to`). */
      readonly from: { readonly x: number; readonly y: number };
      readonly to: { readonly x: number; readonly y: number };
      readonly fromTolerance: number;
      readonly toTolerance: number;
    }
  | {
      readonly kind: 'accessible';
      /** Normalized expected text answer. */
      readonly expected: string;
    };

/** The generated puzzle: PNG bytes for the client plus the secret answer. */
export interface GeneratedPuzzle {
  readonly type: KelidType;
  readonly image: Buffer;
  readonly piece?: Buffer | undefined;
  readonly width: number;
  readonly height: number;
  readonly pieceWidth?: number | undefined;
  readonly pieceHeight?: number | undefined;
  /** Slider: top-left corners of the decoy holes (tests only; never stored or sent). */
  readonly decoys?: readonly { x: number; y: number }[] | undefined;
  /** Number of taps expected (icons: 3-4; swap, pair, shadow: 2). */
  readonly count?: number | undefined;
  /** Swap: the tile grid. */
  readonly columns?: number | undefined;
  readonly rows?: number | undefined;
  readonly answer: PuzzleAnswer;
}
