import { drawIcon, iconColor } from './glyph.js';
import { encodeIndexedPng, snapToPalette } from './png.js';
import { Raster, hsl } from './raster.js';
import { drawLine, paintBackground } from './scene.js';
import { drawPolygons } from './draw.js';
import { allowedGlyphs } from './style.js';
import { HANDED_KINDS, ORIENTED_KINDS, iconMask, type IconKind } from './shapes.js';
import type { Rng } from './rng.js';
import type { GeneratedPuzzle } from './types.js';

export const SHADOW_WIDTH = 360;
export const SHADOW_HEIGHT = 250;
/** Accepted distance of the grab point from the right object's centre. */
export const SHADOW_FROM_TOLERANCE = 19;
/** Accepted distance of the drop point from the shadow's centre (the shadow is larger). */
export const SHADOW_TO_TOLERANCE = 26;
/** Candidates: blind odds after perfect segmentation are 1 in 8. */
export const SHADOW_CANDIDATES = 8;
const SHADOW_RADIUS = 31;
const OBJECT_RADIUS = 18;

interface Candidate {
  readonly kind: IconKind;
  readonly angle: number;
  readonly mirror: boolean;
}

/**
 * Shadow: a dark silhouette in the top part and eight coloured objects below it. One object has
 * exactly the silhouette's shape and pose; the others are the same glyph turned by a quarter,
 * half or three quarters, its mirror image (when the glyph is handed) and different glyphs. The
 * user drags the right object onto the silhouette (or taps the object, then the silhouette). The
 * silhouette is larger than the objects, and colour plays no part. The answer is the object's
 * centre (grab) and the silhouette's centre (drop).
 */
export function generateShadow(rng: Rng): GeneratedPuzzle {
  const image = new Raster(SHADOW_WIDTH, SHADOW_HEIGHT);
  paintBackground(image, rng);

  const kind = rng.pick(allowedGlyphs(rng.style, ORIENTED_KINDS));
  const handed = HANDED_KINDS.includes(kind);
  const pose = rng.between(-0.35, 0.35);
  const truth: Candidate = { kind, angle: pose, mirror: false };
  const candidates: Candidate[] = [truth];
  const turns = rng.shuffle([Math.PI / 2, Math.PI, -Math.PI / 2]);
  for (const turn of turns.slice(0, handed ? 2 : 3)) {
    candidates.push({ kind, angle: pose + turn, mirror: false });
  }
  if (handed) candidates.push({ kind, angle: pose, mirror: true });
  const others = rng
    .shuffle(allowedGlyphs(rng.style, ORIENTED_KINDS).filter((candidate) => candidate !== kind))
    .slice(0, SHADOW_CANDIDATES - candidates.length);
  for (const other of others) {
    candidates.push({ kind: other, angle: rng.between(-0.35, 0.35), mirror: false });
  }
  const order = rng.shuffle(candidates);

  // The silhouette panel: a calm lighter area with the dark shape in it.
  const panelBottom = 104;
  const panel = hsl(rng.between(0, 360), 0.2, 0.9);
  drawPolygons(
    image,
    [
      [
        { x: 10, y: 10 },
        { x: SHADOW_WIDTH - 10, y: 10 },
        { x: SHADOW_WIDTH - 10, y: panelBottom },
        { x: 10, y: panelBottom },
      ],
    ],
    panel,
    0.8,
  );
  const shadowX = rng.between(90, SHADOW_WIDTH - 90);
  const shadowY = rng.between(48, panelBottom - 34);
  const frame = {
    x0: Math.floor(shadowX - SHADOW_RADIUS - 4),
    y0: Math.floor(shadowY - SHADOW_RADIUS - 4),
    width: Math.ceil(SHADOW_RADIUS * 2 + 8),
    height: Math.ceil(SHADOW_RADIUS * 2 + 8),
  };
  const silhouette = iconMask(kind, shadowX, shadowY, SHADOW_RADIUS, pose, frame);
  image.paint(silhouette.blurred(2).shifted(2, 3), [0, 0, 0], 0.25);
  image.paint(silhouette, [34, 38, 56], 0.94);

  // Objects in two rows of four, jittered; lines behind them break up clean segmentation.
  for (let index = 0; index < 4; index += 1) {
    drawLine(
      image,
      { x: rng.between(0, SHADOW_WIDTH), y: rng.between(panelBottom, SHADOW_HEIGHT) },
      { x: rng.between(0, SHADOW_WIDTH), y: rng.between(panelBottom, SHADOW_HEIGHT) },
      rng.between(1.5, 3),
      hsl(rng.between(0, 360), 0.6, 0.5),
      0.45,
    );
  }
  let from = { x: 0, y: 0 };
  order.forEach((candidate, index) => {
    const column = index % 4;
    const row = Math.floor(index / 4);
    const x = 48 + column * 88 + rng.between(-14, 14);
    const y = panelBottom + 40 + row * 62 + rng.between(-6, 6);
    drawIcon(
      image,
      { kind: candidate.kind, color: iconColor(rng, rng.between(0, 360)) },
      x,
      y,
      OBJECT_RADIUS + rng.between(-1, 1),
      candidate.angle,
      candidate.mirror,
      rng.style,
    );
    if (candidate === truth) from = { x: Math.round(x), y: Math.round(y) };
  });
  snapToPalette(image, true, rng.style.ditherPhase);
  return {
    type: 'shadow',
    image: encodeIndexedPng(image),
    width: SHADOW_WIDTH,
    height: SHADOW_HEIGHT,
    count: 2,
    answer: {
      kind: 'shadow',
      from,
      to: { x: Math.round(shadowX), y: Math.round(shadowY) },
      fromTolerance: SHADOW_FROM_TOLERANCE,
      toTolerance: SHADOW_TO_TOLERANCE,
    },
  };
}
