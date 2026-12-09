import { darker, disc, drawLine, lighter, rect } from './draw.js';
import { drawIcon, iconColor } from './glyph.js';
import { encodeIndexedPng, snapToPalette } from './png.js';
import { Raster, hsl } from './raster.js';
import type { Rng } from './rng.js';
import { ICON_KINDS } from './shapes.js';
import { allowedGlyphs } from './style.js';
import type { GeneratedPuzzle } from './types.js';

export const GOBANG_SIZE = 240;
export const GOBANG_COLS = 4;
export const GOBANG_ROWS = 4;

interface Cell {
  readonly col: number;
  readonly row: number;
}

/** All 3-in-a-row lines (horizontal, vertical, diagonal) on a 4x4 grid. */
function linesOfThree(): [Cell, Cell, Cell][] {
  const lines: [Cell, Cell, Cell][] = [];
  for (let r = 0; r < GOBANG_ROWS; r += 1) {
    for (let c = 0; c <= GOBANG_COLS - 3; c += 1) {
      lines.push([
        { col: c, row: r },
        { col: c + 1, row: r },
        { col: c + 2, row: r },
      ]);
    }
  }
  for (let c = 0; c < GOBANG_COLS; c += 1) {
    for (let r = 0; r <= GOBANG_ROWS - 3; r += 1) {
      lines.push([
        { col: c, row: r },
        { col: c, row: r + 1 },
        { col: c, row: r + 2 },
      ]);
    }
  }
  for (let r = 0; r <= GOBANG_ROWS - 3; r += 1) {
    for (let c = 0; c <= GOBANG_COLS - 3; c += 1) {
      lines.push([
        { col: c, row: r },
        { col: c + 1, row: r + 1 },
        { col: c + 2, row: r + 2 },
      ]);
      lines.push([
        { col: c + 2, row: r },
        { col: c + 1, row: r + 1 },
        { col: c, row: r + 2 },
      ]);
    }
  }
  return lines;
}

const ALL_LINES = linesOfThree();
const keyOf = (c: Cell): string => `${c.col},${c.row}`;

/**
 * 3-in-a-Row Lineup (Gobang style): a clean 4x4 board where two matching pieces already sit on a
 * line with one empty slot (`to`), and the third matching piece sits elsewhere (`from`). The user
 * moves `from` onto `to` (drag, tap-tap, or arrow keys) to complete the 3-in-a-row.
 */
export function generateGobang(rng: Rng): GeneratedPuzzle {
  const size = GOBANG_SIZE;
  const tileW = size / GOBANG_COLS;
  const tileH = size / GOBANG_ROWS;

  // Pick target winning line and which cell in it is empty (`to`).
  const targetLine = rng.pick(ALL_LINES);
  const emptyIdx = rng.int(0, 2);
  const to = targetLine[emptyIdx]!;
  const placedTarget = targetLine.filter((_, i) => i !== emptyIdx);
  const lineKeys = new Set(targetLine.map(keyOf));

  // Pick `from` cell off the winning line, not collinearly extending it into an accidental 3-in-a-row.
  const allCells: Cell[] = [];
  for (let row = 0; row < GOBANG_ROWS; row += 1) {
    for (let col = 0; col < GOBANG_COLS; col += 1) {
      allCells.push({ col, row });
    }
  }
  const offLine = rng.shuffle(allCells.filter((c) => !lineKeys.has(keyOf(c))));
  const from = offLine[0]!;

  // Pick distinct glyphs & vibrant colors: 1 target kind + 3 distractor kinds (each placed at most 2x,
  // never forming a 2-in-a-row with an empty third cell that could confuse the user).
  const glyphs = rng.shuffle(allowedGlyphs(rng.style, ICON_KINDS));
  const targetKind = glyphs[0]!;
  const baseHue = rng.between(0, 360);

  const board = new Raster(size, size);
  const boardHue = (baseHue + 180) % 360;
  const bgA = hsl(boardHue, 0.22, 0.88);
  const bgB = hsl(boardHue, 0.2, 0.81);
  board.linearGradient(bgA, bgB, Math.PI / 4);

  // Draw crisp 4x4 board tiles with subtle alternating checkerboard shading and rounded sockets.
  const borderCol = darker(bgB, 0.25);
  for (let row = 0; row < GOBANG_ROWS; row += 1) {
    for (let col = 0; col < GOBANG_COLS; col += 1) {
      const x = col * tileW;
      const y = row * tileH;
      const cellCol = (row + col) % 2 === 0 ? lighter(bgA, 0.15) : darker(bgA, 0.05);
      rect(board, x + 2, y + 2, tileW - 4, tileH - 4, cellCol);
      disc(board, x + tileW / 2, y + tileH / 2, 18, darker(cellCol, 0.12), 0.35);
    }
  }
  for (let i = 1; i < GOBANG_COLS; i += 1) {
    drawLine(board, { x: i * tileW, y: 0 }, { x: i * tileW, y: size }, 1.5, borderCol, 0.65);
  }
  for (let i = 1; i < GOBANG_ROWS; i += 1) {
    drawLine(board, { x: 0, y: i * tileH }, { x: size, y: i * tileH }, 1.5, borderCol, 0.65);
  }

  // Every piece gets its own colour, a slight turn and size: the three matching pieces are the
  // same glyph only, so comparing pixels or picking out one colour does not find them.
  const placePiece = (cell: Cell, kind: (typeof glyphs)[number], hue: number) => {
    const cx = cell.col * tileW + tileW / 2;
    const cy = cell.row * tileH + tileH / 2;
    const color = iconColor(rng, hue);
    drawIcon(
      board,
      { kind, color },
      cx,
      cy,
      rng.between(15.5, 18),
      rng.between(-0.3, 0.3),
      false,
      rng.style,
    );
  };

  // Place the 2 anchored target pieces + the 1 movable target piece (`from`).
  for (const cell of [...placedTarget, from]) placePiece(cell, targetKind, rng.between(0, 360));

  // Place 5–6 single-occurrence distractor pieces so no distractor ever has 2-in-a-row.
  const distractorCells = offLine.slice(1, rng.int(6, 8));
  distractorCells.forEach((cell, idx) => {
    const kind = glyphs[1 + idx]!;
    placePiece(cell, kind, (baseHue + 60 + idx * 52) % 360);
  });

  board.addGrain(rng.pixelNoise(), rng.between(3, 6));
  snapToPalette(board, true, rng.style.ditherPhase);

  return {
    type: 'gobang',
    image: encodeIndexedPng(board),
    width: size,
    height: size,
    count: 2,
    columns: GOBANG_COLS,
    rows: GOBANG_ROWS,
    answer: {
      kind: 'gobang',
      columns: GOBANG_COLS,
      rows: GOBANG_ROWS,
      tileWidth: tileW,
      tileHeight: tileH,
      from,
      to,
    },
  };
}
