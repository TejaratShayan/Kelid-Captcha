import { disc, drawLine, WHITE } from './draw.js';
import { STRUCTURED_FAMILIES, type SceneFamily } from './families.js';
import { encodeIndexedPng, encodeRgbaPng, snapToPalette } from './png.js';
import { Raster, circlePoints, fillPolygons } from './raster.js';
import type { Rng } from './rng.js';
import { paintBackground } from './scene.js';
import type { GeneratedPuzzle } from './types.js';

export const RING_SIZE = 216;
export const RING_INNER_SIZE = 124;
/** Accepted deviation in degrees; see `ROTATE_TOLERANCE` for why it stays above 7.5. */
export const RING_TOLERANCE = 8;

const RING_FAMILIES: readonly SceneFamily[] = [
  ...STRUCTURED_FAMILIES,
  'persianTile',
  'stainedGlass',
  'waves',
];

/**
 * Concentric Ring Alignment: one rich circular picture split into a fixed outer ring (`image`)
 * and a pre-rotated inner disc (`piece`). The user rotates the inner disc until the image seams
 * align seamlessly.
 */
export function generateRing(rng: Rng): GeneratedPuzzle {
  const size = RING_SIZE;
  const innerSize = RING_INNER_SIZE;
  const cx = size / 2;
  const cy = size / 2;
  const innerR = innerSize / 2 - 2;

  // Paint a continuous structured scene on a square canvas.
  const base = new Raster(size, size);
  paintBackground(base, rng, RING_FAMILIES);
  // Add a subtle diagonal landmark line across the seam so alignment is unmistakable.
  const lineAngle = rng.between(0, Math.PI);
  const dx = Math.cos(lineAngle) * size * 0.48;
  const dy = Math.sin(lineAngle) * size * 0.48;
  drawLine(base, { x: cx - dx, y: cy - dy }, { x: cx + dx, y: cy + dy }, 2.2, WHITE, 0.32);

  // Pick a random initial rotation well away from upright (0°).
  const shownAngle = rng.int(42, 318);
  const rad = (shownAngle * Math.PI) / 180;
  const cos = Math.cos(-rad);
  const sin = Math.sin(-rad);

  // Extract the inner circular disc, pre-rotated by `shownAngle`, into a transparent RGBA sprite.
  const piece = new Raster(innerSize, innerSize);
  const half = innerSize / 2;
  const mask = fillPolygons([circlePoints(half, half, innerR)], {
    x0: 0,
    y0: 0,
    width: innerSize,
    height: innerSize,
  });

  for (let y = 0; y < innerSize; y += 1) {
    for (let x = 0; x < innerSize; x += 1) {
      const alpha = mask.at(x, y);
      if (alpha === 0) continue;
      const rx = x - half;
      const ry = y - half;
      const sx = cx + rx * cos - ry * sin;
      const sy = cy + rx * sin + ry * cos;
      const [r, g, b] = base.sample(sx, sy);
      const at = (y * innerSize + x) * 4;
      piece.data[at] = r;
      piece.data[at + 1] = g;
      piece.data[at + 2] = b;
      piece.data[at + 3] = Math.round(alpha * 255);
    }
  }

  // Soft dark recessed socket in the center of the outer ring so the seam pops cleanly.
  disc(base, cx, cy, innerR + 1.5, [18, 22, 32], 0.35);
  base.addGrain(rng.pixelNoise(), rng.range(rng.style.grain));
  snapToPalette(base, true, rng.style.ditherPhase);

  return {
    type: 'ring',
    image: encodeIndexedPng(base),
    piece: encodeRgbaPng(piece),
    width: size,
    height: size,
    pieceWidth: innerSize,
    pieceHeight: innerSize,
    answer: { kind: 'ring', shownAngle, tolerance: RING_TOLERANCE },
  };
}
