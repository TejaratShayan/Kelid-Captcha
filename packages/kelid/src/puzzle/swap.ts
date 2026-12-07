import { encodeIndexedPng, snapToPalette } from './png.js';
import { Raster } from './raster.js';
import { paintBackground, STRUCTURED_FAMILIES } from './scene.js';
import type { Rng } from './rng.js';
import type { GeneratedPuzzle } from './types.js';

export const SWAP_WIDTH = 360;
export const SWAP_HEIGHT = 216;
export const SWAP_COLUMNS = 5;
export const SWAP_ROWS = 3;
/** Two taps in the two wrong tiles; blind odds are 1 in C(15, 2) = 105. */
export const SWAP_TILES = SWAP_COLUMNS * SWAP_ROWS;

const TILE_WIDTH = SWAP_WIDTH / SWAP_COLUMNS;
const TILE_HEIGHT = SWAP_HEIGHT / SWAP_ROWS;
/** The mean colour jump across the borders of the swapped tiles must reach this (sum of channels). */
const MIN_SEAM = 95;

/** Colour distance (sum over channels) between two pixels at data offsets. */
function pixelDistance(raster: Raster, at: number, other: number): number {
  return (
    Math.abs((raster.data[at] as number) - (raster.data[other] as number)) +
    Math.abs((raster.data[at + 1] as number) - (raster.data[other + 1] as number)) +
    Math.abs((raster.data[at + 2] as number) - (raster.data[other + 2] as number))
  );
}

/**
 * How visible the break is: the mean colour jump across the borders between a tile and its
 * neighbours (the two swapped tiles' shared border, if any, is not counted). Measured after the
 * swap; a picture that continues smoothly across the border scores low.
 */
function seamScore(raster: Raster, tiles: readonly Tile[]): number {
  let total = 0;
  let count = 0;
  const w = raster.width;
  for (const { col, row } of tiles) {
    const x0 = col * TILE_WIDTH;
    const y0 = row * TILE_HEIGHT;
    const isTile = (c: number, r: number): boolean => tiles.some((t) => t.col === c && t.row === r);
    if (col > 0 && !isTile(col - 1, row)) {
      for (let y = y0; y < y0 + TILE_HEIGHT; y += 2) {
        total += pixelDistance(raster, (y * w + x0) * 4, (y * w + x0 - 1) * 4);
        count += 1;
      }
    }
    if (col < SWAP_COLUMNS - 1 && !isTile(col + 1, row)) {
      for (let y = y0; y < y0 + TILE_HEIGHT; y += 2) {
        total += pixelDistance(
          raster,
          (y * w + x0 + TILE_WIDTH - 1) * 4,
          (y * w + x0 + TILE_WIDTH) * 4,
        );
        count += 1;
      }
    }
    if (row > 0 && !isTile(col, row - 1)) {
      for (let x = x0; x < x0 + TILE_WIDTH; x += 2) {
        total += pixelDistance(raster, (y0 * w + x) * 4, ((y0 - 1) * w + x) * 4);
        count += 1;
      }
    }
    if (row < SWAP_ROWS - 1 && !isTile(col, row + 1)) {
      for (let x = x0; x < x0 + TILE_WIDTH; x += 2) {
        total += pixelDistance(
          raster,
          ((y0 + TILE_HEIGHT - 1) * w + x) * 4,
          ((y0 + TILE_HEIGHT) * w + x) * 4,
        );
        count += 1;
      }
    }
  }
  return count === 0 ? 0 : total / count;
}

/** Exchanges the pixels of two tiles in place. */
function swapTiles(raster: Raster, a: Tile, b: Tile): void {
  for (let y = 0; y < TILE_HEIGHT; y += 1) {
    for (let x = 0; x < TILE_WIDTH; x += 1) {
      const from = ((a.row * TILE_HEIGHT + y) * raster.width + a.col * TILE_WIDTH + x) * 4;
      const to = ((b.row * TILE_HEIGHT + y) * raster.width + b.col * TILE_WIDTH + x) * 4;
      for (let k = 0; k < 3; k += 1) {
        const held = raster.data[from + k] as number;
        raster.data[from + k] = raster.data[to + k] as number;
        raster.data[to + k] = held;
      }
    }
  }
}

interface Tile {
  readonly col: number;
  readonly row: number;
}

/**
 * Swap: a structured picture (landscape, skyline, sea, fabric, ...) is cut into 5 x 3 tiles by a
 * thin grid and two tiles trade places; the user taps (or drags from one to the other) the two
 * tiles that do not belong. Pairs whose swap leaves no visible break at the tile borders are
 * never chosen. The grid is the same around every tile, and a second layer of
 * grain is added after the swap so the tile edges carry no copy artefacts.
 */
export function generateSwap(rng: Rng): GeneratedPuzzle {
  const scene = new Raster(SWAP_WIDTH, SWAP_HEIGHT);
  paintBackground(scene, rng, STRUCTURED_FAMILIES);

  let best: { a: Tile; b: Tile; seam: number } | undefined;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const first = rng.int(0, SWAP_TILES - 1);
    const second = rng.int(0, SWAP_TILES - 1);
    if (first === second) continue;
    const a = { col: first % SWAP_COLUMNS, row: Math.floor(first / SWAP_COLUMNS) };
    const b = { col: second % SWAP_COLUMNS, row: Math.floor(second / SWAP_COLUMNS) };
    swapTiles(scene, a, b);
    const seam = seamScore(scene, [a, b]);
    swapTiles(scene, a, b);
    if (best === undefined || seam > best.seam) best = { a, b, seam };
    if (seam >= MIN_SEAM) break;
  }
  if (best === undefined) throw new Error('swap tiles could not be chosen');
  swapTiles(scene, best.a, best.b);

  // The grid: a light line with a dark one beside it, the same around every tile.
  for (let col = 1; col < SWAP_COLUMNS; col += 1) {
    const x = col * TILE_WIDTH;
    for (let y = 0; y < SWAP_HEIGHT; y += 1) {
      for (const [dx, level, amount] of [
        [-1, 0, 0.45],
        [0, 255, 0.6],
      ] as const) {
        const at = (y * SWAP_WIDTH + x + dx) * 4;
        for (let k = 0; k < 3; k += 1) {
          scene.data[at + k] = (scene.data[at + k] as number) * (1 - amount) + level * amount;
        }
      }
    }
  }
  for (let row = 1; row < SWAP_ROWS; row += 1) {
    const y = row * TILE_HEIGHT;
    for (let x = 0; x < SWAP_WIDTH; x += 1) {
      for (const [dy, level, amount] of [
        [-1, 0, 0.45],
        [0, 255, 0.6],
      ] as const) {
        const at = ((y + dy) * SWAP_WIDTH + x) * 4;
        for (let k = 0; k < 3; k += 1) {
          scene.data[at + k] = (scene.data[at + k] as number) * (1 - amount) + level * amount;
        }
      }
    }
  }
  scene.addGrain(rng.pixelNoise(), rng.range(rng.style.grain) / 2);
  snapToPalette(scene, true, rng.style.ditherPhase);
  return {
    type: 'swap',
    image: encodeIndexedPng(scene),
    width: SWAP_WIDTH,
    height: SWAP_HEIGHT,
    count: 2,
    columns: SWAP_COLUMNS,
    rows: SWAP_ROWS,
    answer: {
      kind: 'swap',
      columns: SWAP_COLUMNS,
      rows: SWAP_ROWS,
      tileWidth: TILE_WIDTH,
      tileHeight: TILE_HEIGHT,
      a: best.a,
      b: best.b,
    },
  };
}
