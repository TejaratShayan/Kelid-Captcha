import { describe, expect, it } from 'vitest';
import { isPuzzleAnswerCorrect } from '../src/puzzle/answer-check.js';
import { generateGobang } from '../src/puzzle/gobang.js';
import { generateIcons } from '../src/puzzle/icons.js';
import { generateKeypath } from '../src/puzzle/keypath.js';
import { generateOdd } from '../src/puzzle/odd.js';
import { generatePair } from '../src/puzzle/pair.js';
import { generateRing } from '../src/puzzle/ring.js';
import { generateRotate } from '../src/puzzle/rotate.js';
import { generateScale } from '../src/puzzle/scale.js';
import { generateShadow } from '../src/puzzle/shadow.js';
import { generateSlider } from '../src/puzzle/slider.js';
import { generateSwap } from '../src/puzzle/swap.js';
import type { GeneratedPuzzle } from '../src/puzzle/types.js';
import type { KelidSolution } from '../src/types.js';
import { SeededRng } from './support.js';

/**
 * Blind-guess odds: a bot that never looks at the picture and submits answers drawn from the
 * whole input space the real widget offers, or one fixed answer for every puzzle. The measured
 * rates are the per-attempt success of such a bot; each bound is a regression guard with a margin
 * over the expected value. The stream is seeded so a run is reproducible: the bounds are judged on
 * the same sample every time instead of failing at random when a run lands on a bound.
 */
const rng = new SeededRng(0x5eed_0b1d);
const PUZZLES = 40;
const GUESSES = 250;
/** Scale slider range of the widget (packages/web/src/puzzles/scale.ts). */
const SCALE_RANGE: readonly [number, number] = [0.45, 1.6];

type Guess = (puzzle: GeneratedPuzzle) => KelidSolution;
const solution = (type: KelidSolution['type'], rest: Partial<KelidSolution>): KelidSolution =>
  ({ type, ...rest }) as KelidSolution;

function rate(make: () => GeneratedPuzzle, guess: Guess, puzzles = PUZZLES): number {
  let hits = 0;
  for (let p = 0; p < puzzles; p += 1) {
    const puzzle = make();
    for (let g = 0; g < GUESSES; g += 1) {
      if (isPuzzleAnswerCorrect(puzzle.answer, guess(puzzle))) hits += 1;
    }
  }
  return hits / (puzzles * GUESSES);
}

const tap = (puzzle: GeneratedPuzzle): { x: number; y: number } => ({
  x: rng.between(0, puzzle.width),
  y: rng.between(0, puzzle.height),
});
const taps =
  (n: number): Guess =>
  (puzzle) =>
    solution(puzzle.type, { taps: Array.from({ length: n }, () => tap(puzzle)) });
const angle: Guess = (puzzle) => solution(puzzle.type, { angle: rng.between(0, 360) });

/** Best single fixed answer over a grid, judged on a fresh batch of puzzles. */
function bestConstant(
  make: () => GeneratedPuzzle,
  candidates: readonly KelidSolution[],
  puzzles = 300,
): number {
  const batch = Array.from({ length: puzzles }, make);
  let best = 0;
  for (const candidate of candidates) {
    const hits = batch.filter((p) => isPuzzleAnswerCorrect(p.answer, candidate)).length;
    best = Math.max(best, hits / puzzles);
  }
  return best;
}

describe('blind guessing', { timeout: 120_000 }, () => {
  it('rotate', () => {
    const uniform = rate(() => generateRotate(rng), angle);
    const constant = bestConstant(
      () => generateRotate(rng),
      Array.from({ length: 360 }, (_, a) => solution('rotate', { angle: a })),
      400,
    );

    expect(uniform).toBeLessThan(0.06);
    expect(constant).toBeLessThan(0.11);
  });
  it('ring', () => {
    const uniform = rate(() => generateRing(rng), angle);
    const constant = bestConstant(
      () => generateRing(rng),
      Array.from({ length: 360 }, (_, a) => solution('ring', { angle: a })),
      400,
    );

    expect(uniform).toBeLessThan(0.06);
    expect(constant).toBeLessThan(0.11);
  });
  it('scale', () => {
    const uniform = rate(
      () => generateScale(rng),
      () => solution('scale', { scale: rng.between(...SCALE_RANGE) }),
    );
    const constant = bestConstant(
      () => generateScale(rng),
      Array.from({ length: 116 }, (_, i) => solution('scale', { scale: 0.45 + i * 0.01 })),
      400,
    );

    expect(uniform).toBeLessThan(0.125);
    expect(constant).toBeLessThan(0.24);
  });
  it('slider', () => {
    const r = rate(
      () => generateSlider(rng),
      (p) =>
        solution('slider', {
          x: rng.between(0, p.width - (p.pieceWidth ?? 0)),
          y: rng.between(0, p.height),
        }),
      60,
    );

    expect(r).toBeLessThan(0.01);
  });
  it('odd', () => {
    const uniform = rate(() => generateOdd(rng), taps(1));
    const grid: KelidSolution[] = [];
    for (let x = 0; x <= 360; x += 6)
      for (let y = 0; y <= 220; y += 6) grid.push(solution('odd', { taps: [{ x, y }] }));
    const constant = bestConstant(() => generateOdd(rng), grid, 300);

    expect(uniform).toBeLessThan(0.05);
    expect(constant).toBeLessThan(0.12);
  });
  it('tap puzzles', () => {
    const out: Record<string, number> = {
      pair: rate(() => generatePair(rng), taps(2)),
      shadow: rate(() => generateShadow(rng), taps(2)),
      keypath: rate(() => generateKeypath(rng), taps(2)),
      icons: rate(
        () => generateIcons(rng, 'en'),
        (p) => taps(p.count ?? 3)(p),
      ),
      swap: rate(() => generateSwap(rng), taps(2)),
      gobang: rate(() => generateGobang(rng), taps(2)),
    };

    for (const value of Object.values(out)) expect(value).toBeLessThan(0.03);
  });
});
