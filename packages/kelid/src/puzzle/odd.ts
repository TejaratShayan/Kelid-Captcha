import { drawIcon, iconColor } from './glyph.js';
import { scatter } from './layout.js';
import { encodeIndexedPng, snapToPalette } from './png.js';
import { Raster } from './raster.js';
import type { Rng } from './rng.js';
import { paintBackground } from './scene.js';
import { ICON_KINDS } from './shapes.js';
import { allowedGlyphs } from './style.js';
import type { GeneratedPuzzle } from './types.js';

export const ODD_WIDTH = 360;
export const ODD_HEIGHT = 220;
export const ODD_TOLERANCE = 26;

/**
 * Odd-One-Out: 7 to 10 colourful shapes scattered on a rich background; all share the same shape
 * except ONE distinct odd shape. The user taps the odd shape once.
 */
export function generateOdd(rng: Rng): GeneratedPuzzle {
  const width = ODD_WIDTH;
  const height = ODD_HEIGHT;
  const raster = new Raster(width, height);
  paintBackground(raster, rng);

  const glyphs = rng.shuffle(allowedGlyphs(rng.style, ICON_KINDS));
  const majorityKind = glyphs[0]!;
  const oddKind = glyphs[1]!;

  const count = rng.int(7, 10);
  const spots = scatter(
    rng,
    count,
    { left: 34, right: width - 34, top: 34, bottom: height - 34 },
    64,
  );

  const oddIdx = rng.int(0, spots.length - 1);
  const baseHue = rng.between(0, 360);
  const oddSpot = spots[oddIdx]!;

  spots.forEach((spot, index) => {
    const kind = index === oddIdx ? oddKind : majorityKind;
    const hue = (baseHue + index * (360 / spots.length) + rng.between(-12, 12)) % 360;
    const color = iconColor(rng, hue);
    const radius = rng.between(17, 21);
    const angle = rng.between(-0.45, 0.45);
    drawIcon(raster, { kind, color }, spot.x, spot.y, radius, angle, false, rng.style);
  });

  raster.addGrain(rng.pixelNoise(), rng.range(rng.style.grain));
  snapToPalette(raster, true, rng.style.ditherPhase);

  return {
    type: 'odd',
    image: encodeIndexedPng(raster),
    width,
    height,
    count: 1,
    answer: {
      kind: 'odd',
      target: { x: Math.round(oddSpot.x), y: Math.round(oddSpot.y) },
      tolerance: ODD_TOLERANCE,
    },
  };
}
