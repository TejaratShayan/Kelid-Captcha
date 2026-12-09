import { encodeIndexedPng, snapToPalette } from './png.js';
import { circlePoints, hsl, mix, type Point, Raster, type Rgb } from './raster.js';
import { drawPolygons } from './draw.js';
import { UPRIGHT_SCENES } from './rotate-scenes.js';
import type { Rng } from './rng.js';
import type { GeneratedPuzzle } from './types.js';

export const ROTATE_SIZE = 192;
/**
 * Accepted deviation from upright, in degrees. A blind guess lands in the window with odds of
 * 2 x tolerance / 360. It cannot shrink below 7.5: the 15-degree buttons of the widget would then
 * miss an answer that falls between two steps.
 */
export const ROTATE_TOLERANCE = 8;
/** The unrotated scene is larger than the picture so its corners stay filled at any angle. */
const SOURCE = 280;

interface Palette {
  readonly sky: [Rgb, Rgb];
  readonly ground: [Rgb, Rgb];
  readonly hills: [Rgb, Rgb];
  readonly foliage: Rgb;
  readonly stars: boolean;
}

/**
 * Palettes where the sky is NOT always the brighter half (night over snow), so "light on top"
 * does not give the orientation away; the upright trees and houses do.
 */
function randomPalette(rng: Rng): Palette {
  const hue = rng.between(0, 360);
  switch (rng.int(0, 3)) {
    case 0:
      return {
        sky: [hsl(205, 0.7, 0.62), hsl(200, 0.6, 0.86)],
        ground: [hsl(110 + rng.between(-20, 20), 0.45, 0.34), hsl(95, 0.5, 0.26)],
        hills: [hsl(130, 0.35, 0.42), hsl(150, 0.3, 0.32)],
        foliage: hsl(140, 0.55, 0.2),
        stars: false,
      };
    case 1:
      return {
        sky: [hsl(250 + rng.between(-20, 20), 0.5, 0.28), hsl(20, 0.85, 0.62)],
        ground: [hsl(30, 0.35, 0.22), hsl(20, 0.3, 0.16)],
        hills: [hsl(270, 0.3, 0.26), hsl(260, 0.3, 0.2)],
        foliage: hsl(280, 0.3, 0.1),
        stars: false,
      };
    case 2:
      return {
        sky: [hsl(225, 0.6, 0.12), hsl(215, 0.5, 0.26)],
        ground: [hsl(200, 0.2, 0.92), hsl(210, 0.25, 0.8)],
        hills: [hsl(210, 0.2, 0.74), hsl(215, 0.25, 0.64)],
        foliage: hsl(215, 0.4, 0.22),
        stars: true,
      };
    default:
      return {
        sky: [hsl(hue, 0.45, 0.8), hsl(hue + 25, 0.5, 0.9)],
        ground: [hsl(hue + 160, 0.4, 0.4), hsl(hue + 170, 0.45, 0.3)],
        hills: [hsl(hue + 120, 0.35, 0.5), hsl(hue + 140, 0.35, 0.4)],
        foliage: hsl(hue + 150, 0.5, 0.18),
        stars: false,
      };
  }
}

/** An axis-aligned box as a polygon (anti-aliased, unlike `rect`). */
function box(scene: Raster, left: number, top: number, right: number, bottom: number, color: Rgb) {
  drawPolygons(
    scene,
    [
      [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
      ],
    ],
    color,
  );
}

function paintTree(scene: Raster, x: number, base: number, height: number, palette: Palette): void {
  const width = height * 0.4;
  const trunk = height * 0.2;
  box(scene, x - 2.5, base - trunk, x + 2.5, base, [70, 45, 30]);
  for (let tier = 0; tier < 3; tier += 1) {
    const bottom = base - trunk - tier * height * 0.22;
    const top = bottom - height * 0.45;
    const half = width * (1 - tier * 0.22);
    drawPolygons(
      scene,
      [
        [
          { x: x - half, y: bottom },
          { x: x + half, y: bottom },
          { x, y: top },
        ],
      ],
      mix(palette.foliage, [255, 255, 255], tier * 0.08),
    );
  }
}

function paintHouse(scene: Raster, x: number, base: number, size: number, rng: Rng): void {
  const wall = hsl(rng.between(0, 60), 0.5, rng.between(0.55, 0.8));
  const roof = hsl(rng.between(0, 25), 0.6, 0.35);
  box(scene, x - size / 2, base - size * 0.7, x + size / 2, base, wall);
  drawPolygons(
    scene,
    [
      [
        { x: x - size * 0.62, y: base - size * 0.7 },
        { x: x + size * 0.62, y: base - size * 0.7 },
        { x, y: base - size * 1.2 },
      ],
    ],
    roof,
  );
  box(scene, x - size * 0.1, base - size * 0.35, x + size * 0.1, base, [60, 40, 30]);
}

/** The upright scene: sky above, hills, ground below, trees and houses standing on it. */
function paintScene(rng: Rng): Raster {
  // Half of the puzzles show the countryside below; the rest one of the other upright scenes.
  if (rng.chance(0.5)) {
    const other = new Raster(SOURCE, SOURCE);
    rng.pick(UPRIGHT_SCENES)(other, rng);
    return other;
  }
  return paintCountryside(rng);
}

function paintCountryside(rng: Rng): Raster {
  const palette = randomPalette(rng);
  const scene = new Raster(SOURCE, SOURCE);
  const horizon = SOURCE * rng.between(0.5, 0.6);
  scene.linearGradient(palette.sky[0], palette.sky[1], Math.PI / 2);
  if (palette.stars) {
    const noise = rng.pixelNoise();
    for (let index = 0; index < 60; index += 1) {
      const sx = noise() * SOURCE;
      const sy = noise() * horizon;
      drawPolygons(scene, [circlePoints(sx, sy, 0.6 + noise() * 0.9, 8)], [255, 255, 230], 0.9);
    }
  }
  // Sun or moon in the upper half.
  drawPolygons(
    scene,
    [
      circlePoints(
        rng.between(60, SOURCE - 60),
        rng.between(30, horizon * 0.55),
        rng.between(12, 22),
      ),
    ],
    palette.stars ? [240, 240, 225] : [255, 235, 160],
    0.95,
  );
  for (let layer = 0; layer < 2; layer += 1) {
    const amplitude = rng.between(10, 26);
    const frequency = rng.between(0.012, 0.03);
    const phase = rng.between(0, Math.PI * 2);
    const points: Point[] = [];
    for (let x = 0; x <= SOURCE; x += 6) {
      points.push({
        x,
        y: horizon - 8 - layer * 12 + amplitude * Math.sin(x * frequency + phase),
      });
    }
    points.push({ x: SOURCE, y: SOURCE }, { x: 0, y: SOURCE });
    drawPolygons(scene, [points], palette.hills[layer] as Rgb);
  }
  for (let y = Math.ceil(horizon); y < SOURCE; y += 1) {
    const color = mix(palette.ground[0], palette.ground[1], (y - horizon) / (SOURCE - horizon));
    for (let x = 0; x < SOURCE; x += 1) {
      const at = (y * SOURCE + x) * 4;
      scene.data[at] = color[0];
      scene.data[at + 1] = color[1];
      scene.data[at + 2] = color[2];
    }
  }
  const things = rng.int(3, 5);
  for (let index = 0; index < things; index += 1) {
    const x = rng.between(SOURCE * 0.22, SOURCE * 0.78);
    const base = rng.between(horizon + 18, horizon + 70);
    if (rng.chance(0.3)) paintHouse(scene, x, base, rng.between(26, 38), rng);
    else paintTree(scene, x, base, rng.between(34, 60), palette);
  }
  scene.addClouds(rng, 12, 16);
  return scene;
}

/**
 * Rotate: a small landscape (sky, hills, ground, trees, houses) is shown turned by a random angle;
 * the user turns it back upright. The scene is drawn larger and turned by sampling, so no corner or
 * edge tells the angle; the client clips the square to a circle.
 */
export function generateRotate(rng: Rng): GeneratedPuzzle {
  const scene = paintScene(rng);
  // Never close to upright: at least 42 deg away so the puzzle is never "already solved" and
  // even 15-degree button/keyboard steps need at least 3 inputs (matching minKeySamples).
  const shown = rng.int(42, 318);
  const radians = (shown * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const image = new Raster(ROTATE_SIZE, ROTATE_SIZE);
  const centre = ROTATE_SIZE / 2;
  const source = SOURCE / 2;
  for (let y = 0; y < ROTATE_SIZE; y += 1) {
    for (let x = 0; x < ROTATE_SIZE; x += 1) {
      const dx = x + 0.5 - centre;
      const dy = y + 0.5 - centre;
      // Inverse of the clockwise (screen) rotation by `shown`.
      const sx = source + dx * cos + dy * sin;
      const sy = source - dx * sin + dy * cos;
      const x0 = Math.min(SOURCE - 2, Math.max(0, Math.floor(sx)));
      const y0 = Math.min(SOURCE - 2, Math.max(0, Math.floor(sy)));
      const tx = Math.min(1, Math.max(0, sx - x0));
      const ty = Math.min(1, Math.max(0, sy - y0));
      const a = (y0 * SOURCE + x0) * 4;
      const b = a + 4;
      const c = a + SOURCE * 4;
      const d = c + 4;
      const at = (y * ROTATE_SIZE + x) * 4;
      for (let k = 0; k < 3; k += 1) {
        image.data[at + k] =
          (scene.data[a + k] as number) * (1 - tx) * (1 - ty) +
          (scene.data[b + k] as number) * tx * (1 - ty) +
          (scene.data[c + k] as number) * (1 - tx) * ty +
          (scene.data[d + k] as number) * tx * ty;
      }
      image.data[at + 3] = 255;
    }
  }
  image.addGrain(rng.pixelNoise(), rng.range(rng.style.grain) * 0.75);
  snapToPalette(image, true, rng.style.ditherPhase);
  return {
    type: 'rotate',
    image: encodeIndexedPng(image),
    width: ROTATE_SIZE,
    height: ROTATE_SIZE,
    answer: { kind: 'rotate', shownAngle: shown, tolerance: ROTATE_TOLERANCE },
  };
}
