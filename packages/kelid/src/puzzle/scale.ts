import { drawIcon, iconColor } from './glyph.js';
import { encodeIndexedPng, encodeRgbaPng, snapToPalette } from './png.js';
import { Raster } from './raster.js';
import type { Rng } from './rng.js';
import { paintBackground } from './scene.js';
import { ICON_KINDS, iconMask } from './shapes.js';
import { allowedGlyphs } from './style.js';
import type { GeneratedPuzzle } from './types.js';

export const SCALE_WIDTH = 360;
export const SCALE_HEIGHT = 220;
export const SCALE_PIECE_SIZE = 128;
export const SCALE_BASE_RADIUS = 40;
export const SCALE_TOLERANCE = 0.11;

/**
 * Scale Match: draws a bold dark target silhouette at the center of the scene at `targetScale *
 * baseRadius`, and returns a transparent coloured `piece` sprite drawn at `baseRadius`. The user
 * scales the piece (slider or keyboard) until it fits the silhouette.
 */
export function generateScale(rng: Rng): GeneratedPuzzle {
  const width = SCALE_WIDTH;
  const height = SCALE_HEIGHT;
  const cx = width / 2;
  const cy = height / 2;

  const raster = new Raster(width, height);
  paintBackground(raster, rng);

  const kind = rng.pick(allowedGlyphs(rng.style, ICON_KINDS));
  const angle = rng.between(-0.25, 0.25);
  // Choose a target scale clearly different from the starting scale (1.0).
  const targetScale = rng.chance(0.5) ? rng.between(0.56, 0.82) : rng.between(1.18, 1.44);
  const targetRadius = SCALE_BASE_RADIUS * targetScale;

  // Draw crisp high-contrast target silhouette + bright outer rim at center.
  const frame = {
    x0: Math.floor(cx - targetRadius - 6),
    y0: Math.floor(cy - targetRadius - 6),
    width: Math.ceil(targetRadius * 2 + 12),
    height: Math.ceil(targetRadius * 2 + 12),
  };
  const targetMask = iconMask(kind, cx, cy, targetRadius, angle, frame);
  const rim = targetMask
    .blurred(2)
    .combine(targetMask, (blur, base) => Math.min(1, blur * 3) * (1 - base));
  raster.paint(rim, [255, 255, 255], 0.92);
  raster.paint(targetMask, [14, 18, 28], 0.78);

  raster.addGrain(rng.pixelNoise(), rng.range(rng.style.grain));
  snapToPalette(raster, true, rng.style.ditherPhase);

  // Draw the coloured resizable piece sprite at `SCALE_BASE_RADIUS` on a transparent 128x128 canvas.
  const piece = new Raster(SCALE_PIECE_SIZE, SCALE_PIECE_SIZE);
  const color = iconColor(rng, rng.between(0, 360));
  drawIcon(
    piece,
    { kind, color },
    SCALE_PIECE_SIZE / 2,
    SCALE_PIECE_SIZE / 2,
    SCALE_BASE_RADIUS,
    angle,
    false,
    rng.style,
  );

  return {
    type: 'scale',
    image: encodeIndexedPng(raster),
    piece: encodeRgbaPng(piece),
    width,
    height,
    pieceWidth: SCALE_PIECE_SIZE,
    pieceHeight: SCALE_PIECE_SIZE,
    answer: {
      kind: 'scale',
      targetScale: Number(targetScale.toFixed(3)),
      tolerance: SCALE_TOLERANCE,
    },
  };
}
