import type { KelidChallenge, KelidSolution, KelidType } from '../src/types.js';
import type { GeneratedPuzzle } from '../src/puzzle/types.js';
import { humanDrag, humanTaps } from './trace-fixtures.js';

export const SECRET = 'test-secret-of-sufficient-length-000';

/** A puzzle source with a known answer per type (the real drawing is tested in `puzzle/`). */
export const knownPuzzle = async (type: KelidType): Promise<GeneratedPuzzle> => {
  const image = Buffer.from('png-bytes');
  switch (type) {
    case 'slider':
      return {
        type,
        image,
        piece: Buffer.from('piece'),
        width: 320,
        height: 160,
        pieceWidth: 70,
        pieceHeight: 70,
        answer: {
          kind: 'slider',
          x: 180,
          y: 60,
          size: 70,
          start: { x: 6, y: 166 },
          tolerance: 6,
        },
      };
    case 'rotate':
      return {
        type,
        image,
        width: 192,
        height: 192,
        answer: { kind: 'rotate', shownAngle: 100, tolerance: 10 },
      };
    case 'icons':
      return {
        type,
        image,
        width: 340,
        height: 210,
        count: 3,
        answer: {
          kind: 'icons',
          targets: [
            { x: 60, y: 90 },
            { x: 200, y: 120 },
            { x: 130, y: 170 },
          ],
          tolerance: 17,
        },
      };
    case 'swap':
      return {
        type,
        image,
        width: 360,
        height: 216,
        count: 2,
        columns: 5,
        rows: 3,
        answer: {
          kind: 'swap',
          columns: 5,
          rows: 3,
          tileWidth: 72,
          tileHeight: 72,
          a: { col: 1, row: 0 },
          b: { col: 3, row: 2 },
        },
      };
    case 'pair':
      return {
        type,
        image,
        width: 360,
        height: 240,
        count: 2,
        answer: {
          kind: 'pair',
          targets: [
            { x: 60, y: 70 },
            { x: 280, y: 180 },
          ],
          tolerance: 18,
        },
      };
    case 'shadow':
      return {
        type,
        image,
        width: 360,
        height: 250,
        count: 2,
        answer: {
          kind: 'shadow',
          from: { x: 130, y: 190 },
          to: { x: 220, y: 60 },
          fromTolerance: 19,
          toTolerance: 26,
        },
      };
  }
};

/** A drag from `from` to `to` whose first and last samples are the claimed points. */
function linkDrag(
  from: { x: number; y: number },
  to: { x: number; y: number },
  seed: number,
): Omit<KelidSolution, 'id' | 'powNumber' | 'type'> {
  const trace = humanDrag(from.x, to.x, { seed, fromY: from.y, toY: to.y, durationMs: 1000 });
  const first = trace[0] as { x: number; y: number };
  const last = trace[trace.length - 1] as { x: number; y: number };
  return {
    taps: [
      { x: first.x, y: first.y },
      { x: last.x, y: last.y },
    ],
    input: 'pointer',
    trace,
  };
}

/** What a person who solved the known puzzle of `type` sends. */
export function humanAnswer(type: KelidType): Omit<KelidSolution, 'id' | 'powNumber'> {
  switch (type) {
    case 'slider':
      return {
        type,
        x: 182,
        y: 62,
        trace: humanDrag(20, 205, { seed: 11, fromY: 190, toY: 90 }),
      };
    case 'rotate':
      return {
        type,
        angle: 262,
        trace: humanDrag(0, 100, { seed: 5, durationMs: 1200 }).map((s) => ({
          ...s,
          x: 96 + 60 * Math.cos(s.x / 50),
          y: 96 + 60 * Math.sin(s.x / 50),
        })),
      };
    case 'icons': {
      const taps = [
        { x: 62, y: 91 },
        { x: 198, y: 121 },
        { x: 131, y: 168 },
      ];
      return { type, taps, trace: humanTaps(taps) };
    }
    // Inside tiles (1, 0) and (3, 2): grab at one, drop at the other.
    case 'swap':
      return { type, ...linkDrag({ x: 100, y: 30 }, { x: 250, y: 170 }, 21) };
    case 'pair':
      return { type, ...linkDrag({ x: 62, y: 72 }, { x: 278, y: 178 }, 22) };
    case 'shadow':
      return { type, ...linkDrag({ x: 128, y: 188 }, { x: 222, y: 62 }, 23) };
  }
}

/** A controllable clock for the store, Kelid and the gate. */
export function fakeClock(start = 1_700_000_000_000) {
  let now = start;
  const clock = () => now;
  return Object.assign(clock, {
    advance(ms: number) {
      now += ms;
    },
  });
}

/** A solved answer plus the proof of work of a challenge. */
export async function solve(
  challenge: KelidChallenge,
  overrides: Partial<KelidSolution> = {},
): Promise<KelidSolution> {
  const { solvePow } = await import('../src/pow.js');
  const powNumber = challenge.pow === undefined ? 0 : (solvePow(challenge.pow) ?? 0);
  if (challenge.type === undefined) return { id: challenge.id, powNumber, ...overrides };
  return { id: challenge.id, powNumber, ...humanAnswer(challenge.type), ...overrides };
}
