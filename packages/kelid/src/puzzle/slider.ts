import { encodeIndexedPng, encodeRgbaPng, snapToPalette } from './png.js';
import { Mask, Raster, circlePoints, fillPolygons } from './raster.js';
import { paintBackground } from './scene.js';
import { PIECE_KINDS, type PieceKind, pieceMask } from './shapes.js';
import type { Rng } from './rng.js';
import type { GeneratedPuzzle } from './types.js';

export const SLIDER_WIDTH = 360;
export const SLIDER_HEIGHT = 200;
/** Accepted distance between the dropped piece and the true hole (image pixels, Euclidean). */
export const SLIDER_TOLERANCE = 6;
/** Distance of the piece's start corner from the picture's left edge and from its bottom edge. */
export const SLIDER_START_MARGIN = 6;
/** Empty room below the picture for the piece at rest: the piece sprite height plus this. */
export const SLIDER_TRAY_PADDING = 12;
/** Fewest and most holes (the true one included). */
const MIN_HOLES = 3;
const MAX_HOLES = 4;
/** A decoy must overlap the true shape (same position) by less than this. */
const MAX_DECOY_OVERLAP = 0.86;
/** Free space between two holes' bounding boxes and at the picture's edge. */
const HOLE_GAP = 8;
const EDGE_GAP = 4;

/** Moves a mask of a local frame to absolute coordinates. */
function at(mask: Mask, x0: number, y0: number): Mask {
  return new Mask(x0, y0, mask.width, mask.height, mask.data);
}

/** The hole look: darkened inside, inner shadow top-left, highlight bottom-right. */
function shadeHole(scene: Raster, hole: Mask, strength: number): void {
  const lowered = hole.shifted(2, 2);
  const inner = hole.combine(lowered, (a, b) => Math.max(0, a - b));
  const outer = lowered.combine(hole, (a, b) => Math.max(0, a - b));
  scene.shade(hole, 1 - 0.5 * strength);
  scene.shade(inner, 1 - 0.35 * strength);
  scene.paint(outer, [255, 255, 255], 0.4 * strength);
}

interface Hole {
  /** Mask in its local frame (frame x frame, shape centred). */
  readonly mask: Mask;
  readonly box: { x: number; y: number; width: number; height: number };
}

const holeOf = (mask: Mask): Hole => ({
  mask,
  box: mask.bounds() ?? { x: 0, y: 0, width: mask.width, height: mask.height },
});

/**
 * A decoy: the true shape changed in one subtle way (turned, mirrored, resized, other tabs or
 * sides) until it differs from the true one enough to tell apart when looking, but not by
 * darkness, edge strength or size class. Every hole is shaded and sharpened the same way.
 */
function decoyOf(
  truth: Mask,
  kind: PieceKind,
  size: number,
  frame: number,
  rng: Rng,
): Mask | undefined {
  const local = { x0: 0, y0: 0, width: frame, height: frame };
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const variant = rng.int(0, 4);
    let candidate: Mask;
    if (variant === 0) {
      // Same family, other tabs / sides / points.
      candidate = pieceMask(kind, frame / 2, frame / 2, size, local, rng).crisp();
    } else if (variant === 1) {
      candidate = truth.transformed(rng.pick([Math.PI / 2, Math.PI, -Math.PI / 2]), 1);
    } else if (variant === 2) {
      candidate = truth.transformed(0, 1, true);
    } else if (variant === 3) {
      candidate = truth.transformed(
        rng.between(-0.7, 0.7),
        1 + (rng.pick([0.8, 0.86, 1.16, 1.22]) - 1) * rng.style.decoyVariation,
      );
    } else {
      const other = rng.pick(PIECE_KINDS.filter((candidateKind) => candidateKind !== kind));
      candidate = pieceMask(
        other,
        frame / 2,
        frame / 2,
        size * rng.between(0.94, 1.06),
        local,
        rng,
      );
      candidate = candidate.crisp();
    }
    const bounds = candidate.bounds();
    if (bounds === undefined || bounds.width < size * 0.6) continue;
    if (candidate.overlap(truth) < MAX_DECOY_OVERLAP) return candidate;
  }
  return undefined;
}

/** Random frame positions so that no two holes' boxes touch; `undefined` when it does not fit. */
function place(holes: readonly Hole[], rng: Rng): { x: number; y: number }[] | undefined {
  const placed: { x: number; y: number }[] = [];
  const boxes: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const hole of holes) {
    let found = false;
    for (let attempt = 0; attempt < 80 && !found; attempt += 1) {
      const minX = EDGE_GAP - hole.box.x;
      const maxX = SLIDER_WIDTH - EDGE_GAP - hole.box.width - hole.box.x;
      const minY = EDGE_GAP - hole.box.y;
      const maxY = SLIDER_HEIGHT - EDGE_GAP - hole.box.height - hole.box.y;
      if (maxX < minX || maxY < minY) return undefined;
      const x = rng.int(minX, maxX);
      const y = rng.int(minY, maxY);
      const box = {
        left: x + hole.box.x,
        top: y + hole.box.y,
        right: x + hole.box.x + hole.box.width,
        bottom: y + hole.box.y + hole.box.height,
      };
      const clear = boxes.every(
        (other) =>
          box.left >= other.right + HOLE_GAP ||
          box.right <= other.left - HOLE_GAP ||
          box.top >= other.bottom + HOLE_GAP ||
          box.bottom <= other.top - HOLE_GAP,
      );
      if (!clear) continue;
      boxes.push(box);
      placed.push({ x, y });
      found = true;
    }
    if (!found) return undefined;
  }
  return placed;
}

/**
 * Slider jigsaw with several holes: a textured picture with 3-4 hole-shaped dents of which only
 * one matches the piece exactly; the others are turned, mirrored, resized or re-tabbed variants
 * with the same shading, so the user has to compare shapes. The piece is a separate transparent
 * sprite that the user drags freely in 2D from a tray under the picture. The answer is the sprite
 * position (top-left, image pixels) at which it sits in the true hole.
 *
 * The picture is quantised to the palette BEFORE the piece is cut out, and the piece shows
 * texture taken from a shifted place, so comparing its pixels with the (darkened) content of the
 * holes does not reveal the true one.
 */
export function generateSlider(rng: Rng): GeneratedPuzzle {
  const scene = new Raster(SLIDER_WIDTH, SLIDER_HEIGHT);
  paintBackground(scene, rng);
  snapToPalette(scene, true, rng.style.ditherPhase);

  const size = rng.int(36, 44);
  const kind: PieceKind = rng.chance(0.5) ? 'jigsaw' : rng.pick(PIECE_KINDS);
  const frame = Math.ceil(size * 1.8);
  const local = { x0: 0, y0: 0, width: frame, height: frame };
  const truth = pieceMask(kind, frame / 2, frame / 2, size, local, rng).crisp();

  // Decoy shapes are drawn once and re-used across layout attempts (drawing is the costly part).
  const pool: Hole[] = [];
  for (let tries = 0; pool.length < MAX_HOLES - 1 && tries < 12; tries += 1) {
    const decoy = decoyOf(truth, kind, size, frame, rng);
    if (decoy !== undefined) pool.push(holeOf(decoy));
  }
  if (pool.length < MIN_HOLES - 1) throw new Error('slider decoys could not be drawn');

  let holes: Hole[] = [];
  let spots: { x: number; y: number }[] | undefined;
  for (let layout = 0; layout < 40 && spots === undefined; layout += 1) {
    const wanted =
      layout < 25 ? rng.int(MIN_HOLES, Math.min(MAX_HOLES, pool.length + 1)) : MIN_HOLES;
    holes = [holeOf(truth), ...rng.shuffle(pool).slice(0, wanted - 1)];
    spots = place(holes, rng);
  }
  if (spots === undefined) throw new Error('slider layout did not fit');

  const [trueSpot] = spots as [{ x: number; y: number }];

  // The piece: pixels of a shifted place (see above), a soft shadow and a light rim, on a
  // transparent frame x frame sprite.
  const angle = rng.between(0, Math.PI * 2);
  const shift = rng.between(14, 24);
  const dx = Math.round(Math.cos(angle) * shift);
  const dy = Math.round(Math.sin(angle) * shift);
  const piece = new Raster(frame, frame);
  piece.paint(truth.blurred(2).shifted(1, 2), [0, 0, 0], 0.4);
  piece.paint(truth, (x, y) => scene.pixel(trueSpot.x + x + dx, trueSpot.y + y + dy));
  const rim = truth.combine(truth.blurred(2), (a, b) => Math.max(0, a * (1 - b) * 2.2));
  piece.paint(rim, [255, 255, 255], 0.55);

  // Every hole, the true one too, gets a strength from the same range.
  holes.forEach((hole, index) => {
    const spot = (spots as { x: number; y: number }[])[index] as { x: number; y: number };
    shadeHole(scene, at(hole.mask, spot.x, spot.y), rng.between(0.85, 1));
  });
  // A faint round dent that looks like a hole too (never the right shape).
  const ringX = rng.between(20, SLIDER_WIDTH - 20);
  const ringY = rng.between(20, SLIDER_HEIGHT - 20);
  const ring = fillPolygons([circlePoints(ringX, ringY, rng.between(8, 12))], {
    x0: Math.floor(ringX - 14),
    y0: Math.floor(ringY - 14),
    width: 28,
    height: 28,
  });
  scene.shade(ring, 0.8);

  snapToPalette(scene, true, rng.style.ditherPhase);
  return {
    type: 'slider',
    image: encodeIndexedPng(scene),
    piece: encodeRgbaPng(piece),
    width: SLIDER_WIDTH,
    height: SLIDER_HEIGHT,
    pieceWidth: frame,
    pieceHeight: frame,
    decoys: spots.slice(1),
    answer: {
      kind: 'slider',
      x: trueSpot.x,
      y: trueSpot.y,
      size: frame,
      start: { x: SLIDER_START_MARGIN, y: SLIDER_HEIGHT + SLIDER_START_MARGIN },
      tolerance: SLIDER_TOLERANCE,
    },
  };
}
