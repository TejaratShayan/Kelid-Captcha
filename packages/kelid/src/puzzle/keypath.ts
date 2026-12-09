import { darker, disc, drawLine, WHITE } from './draw.js';
import { drawIcon, iconColor } from './glyph.js';
import { encodeIndexedPng, snapToPalette } from './png.js';
import { Raster, type Point, type Rgb } from './raster.js';
import type { Rng } from './rng.js';
import { paintBackground } from './scene.js';
import type { GeneratedPuzzle } from './types.js';

export const KEYPATH_WIDTH = 360;
export const KEYPATH_HEIGHT = 220;
export const KEYPATH_TOLERANCE = 30;

function cubicPoint(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u ** 3 * p0.x + 3 * u ** 2 * t * p1.x + 3 * u * t ** 2 * p2.x + t ** 3 * p3.x,
    y: u ** 3 * p0.y + 3 * u ** 2 * t * p1.y + 3 * u * t ** 2 * p2.y + t ** 3 * p3.y,
  };
}

function drawTube(raster: Raster, p0: Point, p1: Point, p2: Point, p3: Point, color: Rgb): void {
  const steps = 28;
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    pts.push(cubicPoint(p0, p1, p2, p3, i / steps));
  }
  const outline: Rgb = [22, 26, 36];
  for (let i = 1; i < pts.length; i += 1) {
    drawLine(raster, pts[i - 1]!, pts[i]!, 8.5, outline, 0.82);
  }
  for (let i = 1; i < pts.length; i += 1) {
    drawLine(raster, pts[i - 1]!, pts[i]!, 4.8, color, 0.96);
  }
}

/**
 * Key-to-Lock Path (signature Kelid puzzle): 3 distinct curved paths connect 3 left starting
 * nodes to 3 right lock targets. One left node holds the golden Key (`from`); the user drags or
 * taps from the Key to the connected target (`to`) at the other end of its path.
 */
export function generateKeypath(rng: Rng): GeneratedPuzzle {
  const width = KEYPATH_WIDTH;
  const height = KEYPATH_HEIGHT;
  const raster = new Raster(width, height);
  paintBackground(raster, rng);
  // Subtle veil so the curved paths stand out cleanly over any scene family.
  for (let i = 0; i < raster.data.length; i += 4) {
    raster.data[i] = raster.data[i]! * 0.72 + 24;
    raster.data[i + 1] = raster.data[i + 1]! * 0.72 + 28;
    raster.data[i + 2] = raster.data[i + 2]! * 0.72 + 36;
  }

  const leftX = 44 + Math.round(rng.between(-6, 6));
  const rightX = width - 44 + Math.round(rng.between(-6, 6));
  const lanes = [44, 110, 176].map((y) => y + Math.round(rng.between(-12, 12)));
  const perm = rng.shuffle([0, 1, 2]);
  const keyLane = rng.int(0, 2);
  const targetLane = perm[keyLane]!;

  const baseHue = rng.between(0, 360);
  // All paths share one colour and are stacked in random order: neither a colour match between
  // the two ends nor "the path on top at a crossing is the key's" gives the answer away. A person
  // follows the smooth curves; a bot has to trace them.
  const pathColor = iconColor(rng, baseHue);
  const drawOrder = rng.shuffle([0, 1, 2]);

  for (const i of drawOrder) {
    const start: Point = { x: leftX, y: lanes[i]! };
    const end: Point = { x: rightX, y: lanes[perm[i]!]! };
    const mid1Y = rng.between(30, height - 30);
    const mid2Y = rng.between(30, height - 30);
    const c1: Point = { x: width * rng.between(0.32, 0.44), y: mid1Y };
    const c2: Point = { x: width * rng.between(0.56, 0.68), y: mid2Y };
    drawTube(raster, start, c1, c2, end, pathColor);
  }

  // Draw left starting medallions (decoy dots + golden Key on `keyLane`).
  for (let i = 0; i < 3; i += 1) {
    const y = lanes[i]!;
    if (i === keyLane) {
      disc(raster, leftX, y, 22, [255, 220, 90], 0.96);
      disc(raster, leftX, y, 18, [40, 32, 16], 0.85);
      drawIcon(
        raster,
        { kind: 'key', color: [255, 206, 56] },
        leftX,
        y,
        15,
        -0.35,
        false,
        rng.style,
      );
    } else {
      disc(raster, leftX, y, 14, WHITE, 0.92);
      disc(raster, leftX, y, 9, darker([120, 130, 150], 0.35), 0.95);
    }
  }

  // Draw right target lock/shield medallions.
  for (let i = 0; i < 3; i += 1) {
    const y = lanes[i]!;
    disc(raster, rightX, y, 21, WHITE, 0.95);
    disc(raster, rightX, y, 17, [30, 38, 56], 0.92);
    drawIcon(
      raster,
      { kind: 'shield', color: iconColor(rng, (baseHue + 40 + i * 90) % 360) },
      rightX,
      y,
      13,
      0,
      false,
      rng.style,
    );
  }

  raster.addGrain(rng.pixelNoise(), rng.between(3, 6));
  snapToPalette(raster, true, rng.style.ditherPhase);

  return {
    type: 'keypath',
    image: encodeIndexedPng(raster),
    width,
    height,
    count: 2,
    answer: {
      kind: 'keypath',
      from: { x: leftX, y: lanes[keyLane]! },
      to: { x: rightX, y: lanes[targetLane]! },
      fromTolerance: KEYPATH_TOLERANCE,
      toTolerance: KEYPATH_TOLERANCE,
    },
  };
}
