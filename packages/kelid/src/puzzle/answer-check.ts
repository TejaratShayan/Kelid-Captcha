import type { KelidSolution } from '../types.js';
import { normalizeAccessibleAnswer } from './accessible.js';
import type { PuzzleAnswer } from './types.js';

const finite = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value);

/** Shortest distance between two angles in degrees (0..180). */
export function angleDistance(a: number, b: number): number {
  const diff = (((a - b) % 360) + 360) % 360;
  return Math.min(diff, 360 - diff);
}

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Tile {
  readonly col: number;
  readonly row: number;
}

/** The tiles under two taps; undefined unless there are exactly two taps inside the picture. */
function tilesOf(
  answer: {
    readonly columns: number;
    readonly rows: number;
    readonly tileWidth: number;
    readonly tileHeight: number;
  },
  taps: readonly Point[] | undefined,
): [Tile, Tile] | undefined {
  if (taps === undefined || taps.length !== 2) return undefined;
  const tiles = taps.map((tap) => ({
    col: Math.floor(tap.x / answer.tileWidth),
    row: Math.floor(tap.y / answer.tileHeight),
  }));
  const inside = tiles.every(
    (tile) => tile.col >= 0 && tile.col < answer.columns && tile.row >= 0 && tile.row < answer.rows,
  );
  return inside ? (tiles as [Tile, Tile]) : undefined;
}

/**
 * Is the answer inside the tolerance window? Pure; the caller has already matched the type. The
 * result says nothing about why it failed and is never shown to the client.
 */
export function isPuzzleAnswerCorrect(answer: PuzzleAnswer, solution: KelidSolution): boolean {
  switch (answer.kind) {
    case 'slider':
      // A stale client sends only `x`: `y` is missing and the answer is simply wrong.
      return (
        finite(solution.x) &&
        finite(solution.y) &&
        Math.hypot(solution.x - answer.x, solution.y - answer.y) <= answer.tolerance
      );
    case 'rotate':
      // The picture was shown turned by `shownAngle`; upright again when the sum is 0 (mod 360).
      return (
        finite(solution.angle) &&
        angleDistance(answer.shownAngle + solution.angle, 0) <= answer.tolerance
      );
    case 'swap': {
      const tiles = tilesOf(answer, solution.taps);
      if (tiles === undefined) return false;
      const [first, second] = tiles;
      const same = (p: Tile, q: Tile): boolean => p.col === q.col && p.row === q.row;
      return (
        (same(first, answer.a) && same(second, answer.b)) ||
        (same(first, answer.b) && same(second, answer.a))
      );
    }
    case 'pair': {
      const taps = solution.taps;
      if (taps === undefined || taps.length !== 2) return false;
      const [p, q] = taps as [Point, Point];
      const [t0, t1] = answer.targets;
      const near = (tap: Point, target: Point): boolean =>
        Math.hypot(tap.x - target.x, tap.y - target.y) <= answer.tolerance;
      return (near(p, t0) && near(q, t1)) || (near(p, t1) && near(q, t0));
    }
    case 'shadow': {
      const taps = solution.taps;
      if (taps === undefined || taps.length !== 2) return false;
      const [grab, drop] = taps as [Point, Point];
      return (
        Math.hypot(grab.x - answer.from.x, grab.y - answer.from.y) <= answer.fromTolerance &&
        Math.hypot(drop.x - answer.to.x, drop.y - answer.to.y) <= answer.toTolerance
      );
    }
    case 'icons': {
      const taps = solution.taps;
      if (taps === undefined || taps.length !== answer.targets.length) return false;
      return answer.targets.every((target, index) => {
        const tap = taps[index] as { x: number; y: number };
        return Math.hypot(tap.x - target.x, tap.y - target.y) <= answer.tolerance;
      });
    }
    case 'ring':
      return (
        finite(solution.angle) &&
        angleDistance(answer.shownAngle + solution.angle, 0) <= answer.tolerance
      );
    case 'gobang': {
      const tiles = tilesOf(answer, solution.taps);
      if (tiles === undefined) return false;
      const [first, second] = tiles;
      return (
        first.col === answer.from.col &&
        first.row === answer.from.row &&
        second.col === answer.to.col &&
        second.row === answer.to.row
      );
    }
    case 'odd': {
      const taps = solution.taps;
      if (taps === undefined || taps.length !== 1) return false;
      const tap = taps[0] as Point;
      return Math.hypot(tap.x - answer.target.x, tap.y - answer.target.y) <= answer.tolerance;
    }
    case 'scale':
      return (
        finite(solution.scale) && Math.abs(solution.scale - answer.targetScale) <= answer.tolerance
      );
    case 'keypath': {
      const taps = solution.taps;
      if (taps === undefined || taps.length !== 2) return false;
      const [grab, drop] = taps as [Point, Point];
      return (
        Math.hypot(grab.x - answer.from.x, grab.y - answer.from.y) <= answer.fromTolerance &&
        Math.hypot(drop.x - answer.to.x, drop.y - answer.to.y) <= answer.toTolerance
      );
    }
    case 'accessible':
      return (
        typeof solution.text === 'string' &&
        normalizeAccessibleAnswer(solution.text) === answer.expected
      );
  }
}
