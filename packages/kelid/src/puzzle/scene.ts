import { drawLine } from './draw.js';
import { PAINTERS, SCENE_FAMILIES, type SceneFamily } from './families.js';
import { hsl, type Raster, type Rgb } from './raster.js';
import type { Rng } from './rng.js';

export { drawLine, drawPolygons } from './draw.js';
export { SCENE_FAMILIES, STRUCTURED_FAMILIES, type SceneFamily } from './families.js';

/** A random harmonious palette: a base hue with neighbours, varied lightness. */
export function randomPalette(rng: Rng, size: number): Rgb[] {
  const { style } = rng;
  const base = style.hueShift + 360 * rng.float() ** style.hueGamma;
  const spread = rng.range(style.paletteSpread);
  return Array.from({ length: size }, () =>
    hsl(
      base + rng.between(-spread, spread),
      rng.range(style.paletteSaturation),
      rng.range(style.paletteLightness),
    ),
  );
}

/**
 * Textured, busy background: a random picture family (landscape, skyline, water, starfield,
 * textile, geometric mosaic, bokeh, organic blobs ...), smooth clouds, crossing lines and grain.
 * Dithering to the palette happens later, so the final noise also hides gradient edges. Returns
 * the family that was drawn (tests and sample rendering).
 */
export function paintBackground(
  raster: Raster,
  rng: Rng,
  families: readonly SceneFamily[] = SCENE_FAMILIES,
): SceneFamily | 'custom' {
  const palette = randomPalette(rng, 7);
  const { style, customPainters } = rng;
  const extras = customPainters?.painters;
  let family: SceneFamily | 'custom';
  if (extras !== undefined && extras.length > 0 && customPainters?.replacePainters === true) {
    rng.pick(extras)(raster, rng, palette);
    family = 'custom';
  } else if (
    extras !== undefined &&
    extras.length > 0 &&
    rng.chance(extras.length / (families.length + extras.length))
  ) {
    rng.pick(extras)(raster, rng, palette);
    family = 'custom';
  } else {
    const picked = rng.weighted(families, (candidate) => style.familyWeights[candidate] ?? 1);
    PAINTERS[picked](raster, rng, palette);
    family = picked;
  }
  raster.addClouds(rng, rng.range(style.cloudAmplitude), rng.range(style.cloudCell));
  const lines = rng.int(style.lineCount[0], style.lineCount[1]);
  for (let index = 0; index < lines; index += 1) {
    drawLine(
      raster,
      { x: rng.between(-10, raster.width), y: rng.between(0, raster.height) },
      { x: rng.between(0, raster.width + 10), y: rng.between(0, raster.height) },
      rng.range(style.lineWidth),
      rng.chance(0.5) ? [255, 255, 255] : [20, 20, 30],
      rng.range(style.lineOpacity),
    );
  }
  raster.addGrain(rng.pixelNoise(), rng.range(style.grain));
  return family;
}
