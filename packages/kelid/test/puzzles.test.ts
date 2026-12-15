import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { inflateSync } from 'node:zlib';
import { KelidError } from '../src/types.js';
import { describe, expect, it, vi } from 'vitest';
import { angleDistance, isPuzzleAnswerCorrect } from '../src/puzzle/answer-check.js';
import { generateGobang } from '../src/puzzle/gobang.js';
import {
  generateIcons,
  ICONS_STRIP,
  ICONS_WIDTH,
  legendLayout,
  registerPromptLocale,
} from '../src/puzzle/icons.js';
import { generateKeypath } from '../src/puzzle/keypath.js';
import { generateOdd } from '../src/puzzle/odd.js';
import { PuzzleGenerator } from '../src/puzzle/puzzle-generator.js';
import { Rng } from '../src/puzzle/rng.js';
import { generatePair, PAIR_OBJECTS } from '../src/puzzle/pair.js';
import { generateRing } from '../src/puzzle/ring.js';
import { generateRotate } from '../src/puzzle/rotate.js';
import { generateScale } from '../src/puzzle/scale.js';
import { generateShadow } from '../src/puzzle/shadow.js';
import { generateSlider } from '../src/puzzle/slider.js';
import { generateSwap, SWAP_COLUMNS, SWAP_ROWS } from '../src/puzzle/swap.js';
import { SCENE_FAMILIES, paintBackground } from '../src/puzzle/scene.js';
import { Raster } from '../src/puzzle/raster.js';
import { SeededRng } from './support.js';
import { ICON_KINDS } from '../src/puzzle/shapes.js';
import type { GeneratedPuzzle } from '../src/puzzle/types.js';

const SIGNATURE = '89504e470d0a1a0a';

/** Reads the header of a PNG and checks the IDAT stream inflates to the expected length. */
function inspect(png: Buffer): { width: number; height: number; colorType: number } {
  expect(png.subarray(0, 8).toString('hex')).toBe(SIGNATURE);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const colorType = png[25] as number;
  const idat: Buffer[] = [];
  let at = 8;
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.subarray(at + 4, at + 8).toString('ascii');
    if (type === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const bytesPerPixel = colorType === 6 ? 4 : 1;
  expect(inflateSync(Buffer.concat(idat)).length).toBe((width * bytesPerPixel + 1) * height);
  return { width, height, colorType };
}

const generators = {
  slider: generateSlider,
  rotate: generateRotate,
  icons: generateIcons,
  swap: generateSwap,
  pair: generatePair,
  shadow: generateShadow,
  ring: generateRing,
  gobang: generateGobang,
  odd: generateOdd,
  scale: generateScale,
  keypath: generateKeypath,
} as const;

describe.each(Object.entries(generators))('%s puzzle', (name, generate) => {
  it('is a valid raster PNG, small, with the size it announces', () => {
    const puzzle = generate(new Rng());
    expect(puzzle.type).toBe(name);
    const header = inspect(puzzle.image);
    expect(header).toMatchObject({ width: puzzle.width, height: puzzle.height, colorType: 3 });
    const total = puzzle.image.length + (puzzle.piece?.length ?? 0);
    expect(total).toBeLessThan(60 * 1024);
  });

  it('randomises everything: images and answers differ between puzzles', () => {
    // Seeded per puzzle, so the answer-variety bound cannot fail by chance.
    const puzzles = Array.from({ length: 12 }, (_, index) => generate(new SeededRng(index + 1)));
    expect(new Set(puzzles.map((p) => p.image.toString('base64'))).size).toBe(12);
    expect(new Set(puzzles.map((p) => JSON.stringify(p.answer))).size).toBeGreaterThan(8);
  });

  it('generates quickly (generous bound; the measured p95 is much lower)', () => {
    const times: number[] = [];
    for (let index = 0; index < 25; index += 1) {
      const start = performance.now();
      generate(new Rng());
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    // V8 coverage instrumentation & shared CI runners add ~2-3x overhead to tight pixel loops.
    const budgetMs = process.env.CI === 'true' ? 500 : 150;
    expect(times[Math.floor(times.length * 0.95)] as number).toBeLessThan(budgetMs);
  });
});

describe('slider', () => {
  const sliders = () => Array.from({ length: 12 }, () => generateSlider(new Rng()));

  it('has a square transparent piece sprite and an answer inside the picture', () => {
    for (const puzzle of sliders() as Required<GeneratedPuzzle>[]) {
      const header = inspect(puzzle.piece);
      expect(header).toMatchObject({
        width: puzzle.pieceWidth,
        height: puzzle.pieceHeight,
        colorType: 6,
      });
      if (puzzle.answer.kind !== 'slider') throw new Error('kind');
      const { x, y, size, start } = puzzle.answer;
      expect(size).toBe(puzzle.pieceWidth);
      expect(x).toBeGreaterThan(-size / 2);
      expect(x).toBeLessThan(puzzle.width - size / 2);
      expect(y).toBeGreaterThan(-size / 2);
      expect(y).toBeLessThan(puzzle.height - size / 2);
      // The piece rests below the picture, at the left.
      expect(start.y).toBeGreaterThanOrEqual(puzzle.height);
    }
  });

  it('shows 3-4 holes at distinct places, so x and y both vary and decoys are far from the answer', () => {
    const seenX = new Set<number>();
    const seenY = new Set<number>();
    const counts = new Set<number>();
    for (const puzzle of sliders()) {
      if (puzzle.answer.kind !== 'slider') throw new Error('kind');
      const { x, y, tolerance } = puzzle.answer;
      const decoys = puzzle.decoys ?? [];
      counts.add(decoys.length + 1);
      expect(decoys.length).toBeGreaterThanOrEqual(2);
      expect(decoys.length).toBeLessThanOrEqual(3);
      seenX.add(x);
      seenY.add(y);
      for (const decoy of decoys) {
        // A drop on a decoy can never fall inside the tolerance of the true spot.
        expect(Math.hypot(decoy.x - x, decoy.y - y)).toBeGreaterThan(tolerance * 4);
        const dropped = { id: 'x'.repeat(8), powNumber: 0, x: decoy.x, y: decoy.y };
        expect(isPuzzleAnswerCorrect(puzzle.answer, dropped)).toBe(false);
      }
    }
    expect(seenX.size).toBeGreaterThan(6);
    expect(seenY.size).toBeGreaterThan(6);
    expect([...counts].every((count) => count >= 3 && count <= 4)).toBe(true);
  });

  it('accepts a drop within the tolerance of the true spot and rejects the rest', () => {
    const { answer } = generateSlider(new Rng());
    if (answer.kind !== 'slider') throw new Error('kind');
    const check = (x: number, y: number) =>
      isPuzzleAnswerCorrect(answer, { id: 'x'.repeat(8), powNumber: 0, x, y });
    expect(check(answer.x, answer.y)).toBe(true);
    expect(check(answer.x + answer.tolerance, answer.y)).toBe(true);
    expect(check(answer.x, answer.y - answer.tolerance)).toBe(true);
    expect(check(answer.x + answer.tolerance, answer.y + answer.tolerance)).toBe(false);
    expect(check(answer.x + answer.tolerance + 1, answer.y)).toBe(false);
    expect(check(answer.x, answer.y + answer.tolerance + 1)).toBe(false);
    expect(check(0, 0)).toBe(false);
    expect(check(Number.NaN, answer.y)).toBe(false);
  });

  it('fails an old-style answer that carries only x (no crash)', () => {
    const { answer } = generateSlider(new Rng());
    if (answer.kind !== 'slider') throw new Error('kind');
    const stale = { id: 'x'.repeat(8), powNumber: 0, x: answer.x };
    expect(isPuzzleAnswerCorrect(answer, stale)).toBe(false);
  });
});

describe('rotate', () => {
  it('is never shown (almost) upright, and the answer wraps around 360', () => {
    for (let index = 0; index < 30; index += 1) {
      const { answer } = generateRotate(new Rng());
      if (answer.kind !== 'rotate') throw new Error('kind');
      expect(angleDistance(answer.shownAngle, 0)).toBeGreaterThanOrEqual(42);
      const upright = 360 - answer.shownAngle;
      const check = (angle: number) =>
        isPuzzleAnswerCorrect(answer, { id: 'x'.repeat(8), powNumber: 0, angle });
      expect(check(upright)).toBe(true);
      expect(check(upright + 360)).toBe(true);
      expect(check(upright - 360)).toBe(true);
      expect(check(upright + answer.tolerance)).toBe(true);
      expect(check(upright + answer.tolerance + 1)).toBe(false);
      expect(check(upright + 180)).toBe(false);
      expect(check(0)).toBe(false);
    }
  });
});

describe('icons', () => {
  it('keeps every legend item inside the picture margins for 3 and 4 targets, both locales', () => {
    for (const locale of ['fa', 'en'] as const) {
      for (const count of [3, 4]) {
        const layout = legendLayout(locale, count, (size) => size * 7);
        expect(layout.fontSize).toBeGreaterThanOrEqual(14);
        for (const item of layout.items) {
          expect(item.left).toBeGreaterThanOrEqual(10);
          expect(item.right).toBeLessThanOrEqual(ICONS_WIDTH - 10);
        }
      }
    }
  });

  it('asks for 3 or 4 taps inside the scene below the prompt strip, far apart', () => {
    for (let index = 0; index < 20; index += 1) {
      const puzzle = generateIcons(new Rng());
      if (puzzle.answer.kind !== 'icons') throw new Error('kind');
      const { targets } = puzzle.answer;
      expect([3, 4]).toContain(puzzle.count);
      expect(targets).toHaveLength(puzzle.count as number);
      for (const target of targets) expect(target.y).toBeGreaterThan(ICONS_STRIP);
      for (let a = 0; a < targets.length; a += 1) {
        for (let b = a + 1; b < targets.length; b += 1) {
          const [p, q] = [targets[a], targets[b]] as [
            { x: number; y: number },
            { x: number; y: number },
          ];
          expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(puzzle.answer.tolerance * 2);
        }
      }
    }
  });

  it('needs the right icons in the right order', () => {
    const { answer } = generateIcons(new Rng());
    if (answer.kind !== 'icons') throw new Error('kind');
    const check = (taps: { x: number; y: number }[]) =>
      isPuzzleAnswerCorrect(answer, { id: 'x'.repeat(8), powNumber: 0, taps });
    const exact = answer.targets.map((t) => ({ ...t }));
    expect(check(exact)).toBe(true);
    expect(check(exact.map((t) => ({ x: t.x + answer.tolerance - 1, y: t.y })))).toBe(true);
    expect(check(exact.map((t) => ({ x: t.x + answer.tolerance + 2, y: t.y })))).toBe(false);
    expect(check([...exact].reverse())).toBe(false);
    expect(check(exact.slice(0, -1))).toBe(false);
    expect(check([...exact, exact[0] as { x: number; y: number }])).toBe(false);
  });

  it('supports custom server prompt locales and falls back cleanly for unknown locales', () => {
    registerPromptLocale('custom-rtl', {
      text: 'به ترتیب لمس کنید',
      digits: ['۱', '۲', '۳', '۴'],
      rtl: true,
    });
    const custom = generateIcons(new Rng(), 'custom-rtl');
    expect(custom.type).toBe('icons');
    const fallback = generateIcons(new Rng(), 'de');
    expect(fallback.type).toBe('icons');
  });
});

const sol = (taps: { x: number; y: number }[]) => ({ id: 'x'.repeat(8), powNumber: 0, taps });

describe('swap', () => {
  it('swaps two different tiles of a 5 x 3 grid; either tap order is accepted, nothing else', () => {
    for (let index = 0; index < 20; index += 1) {
      const { answer, columns, rows, count } = generateSwap(new Rng());
      if (answer.kind !== 'swap') throw new Error('kind');
      expect([columns, rows, count]).toEqual([SWAP_COLUMNS, SWAP_ROWS, 2]);
      expect(answer.a).not.toEqual(answer.b);
      const centre = (t: { col: number; row: number }) => ({
        x: (t.col + 0.5) * answer.tileWidth,
        y: (t.row + 0.5) * answer.tileHeight,
      });
      const [a, b] = [centre(answer.a), centre(answer.b)];
      expect(isPuzzleAnswerCorrect(answer, sol([a, b]))).toBe(true);
      expect(isPuzzleAnswerCorrect(answer, sol([b, a]))).toBe(true);
      // Anywhere inside the tile counts; the neighbour tile, one tile twice or one tap do not.
      expect(isPuzzleAnswerCorrect(answer, sol([{ x: a.x + 30, y: a.y - 30 }, b]))).toBe(true);
      expect(isPuzzleAnswerCorrect(answer, sol([a, a]))).toBe(false);
      expect(isPuzzleAnswerCorrect(answer, sol([a]))).toBe(false);
      expect(isPuzzleAnswerCorrect(answer, sol([a, b, b]))).toBe(false);
      expect(isPuzzleAnswerCorrect(answer, sol([a, { x: -5, y: 10 }]))).toBe(false);
      expect(isPuzzleAnswerCorrect(answer, sol([a, { x: 9999, y: 10 }]))).toBe(false);
    }
  });
});

describe('pair', () => {
  it('has nine shapes, twins far apart, and needs both twins (either order)', () => {
    for (let index = 0; index < 20; index += 1) {
      const { answer, count } = generatePair(new Rng());
      if (answer.kind !== 'pair') throw new Error('kind');
      expect(count).toBe(2);
      expect(PAIR_OBJECTS).toBe(9);
      const [p, q] = answer.targets;
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(90);
      expect(isPuzzleAnswerCorrect(answer, sol([p, q]))).toBe(true);
      expect(isPuzzleAnswerCorrect(answer, sol([q, p]))).toBe(true);
      expect(isPuzzleAnswerCorrect(answer, sol([{ x: p.x + 17, y: p.y }, q]))).toBe(true);
      expect(isPuzzleAnswerCorrect(answer, sol([{ x: p.x + 19, y: p.y }, q]))).toBe(false);
      expect(isPuzzleAnswerCorrect(answer, sol([p, p]))).toBe(false);
      expect(isPuzzleAnswerCorrect(answer, sol([p]))).toBe(false);
    }
  });
});

describe('shadow', () => {
  it('needs the grab on the right object and the drop on the silhouette, in that order', () => {
    for (let index = 0; index < 20; index += 1) {
      const { answer, count } = generateShadow(new Rng());
      if (answer.kind !== 'shadow') throw new Error('kind');
      expect(count).toBe(2);
      const { from, to } = answer;
      expect(to.y).toBeLessThan(from.y);
      expect(isPuzzleAnswerCorrect(answer, sol([from, to]))).toBe(true);
      expect(isPuzzleAnswerCorrect(answer, sol([to, from]))).toBe(false);
      expect(isPuzzleAnswerCorrect(answer, sol([from, { x: to.x + 27, y: to.y }]))).toBe(false);
      expect(isPuzzleAnswerCorrect(answer, sol([{ x: from.x + 20, y: from.y }, to]))).toBe(false);
      expect(isPuzzleAnswerCorrect(answer, sol([from, to, to]))).toBe(false);
    }
  });
});

describe('scene families and glyphs', () => {
  it('draws every family without error, differently each time', () => {
    for (const family of SCENE_FAMILIES) {
      const a = new Raster(120, 80);
      const b = new Raster(120, 80);
      expect(paintBackground(a, new Rng(), [family])).toBe(family);
      paintBackground(b, new Rng(), [family]);
      expect(Buffer.compare(Buffer.from(a.data), Buffer.from(b.data))).not.toBe(0);
    }
  });

  it('offers many distinct glyphs', () => {
    expect(new Set(ICON_KINDS).size).toBe(ICON_KINDS.length);
    expect(ICON_KINDS.length).toBeGreaterThanOrEqual(25);
  });

  it('shows a wide variety of families across puzzles', () => {
    // Seeded: with a fresh CSPRNG, 120 draws miss one of the families about 2% of the time.
    const rng = new SeededRng(0xfa_31_1e5);
    const seen = new Set<string>();
    for (let index = 0; index < 120; index += 1) {
      seen.add(paintBackground(new Raster(24, 16), rng));
    }
    expect(seen.size).toBe(SCENE_FAMILIES.length);
  });
});

describe('PuzzleGenerator', () => {
  it('produces every type and refuses work beyond its bounded queue', async () => {
    const generator = new PuzzleGenerator({ concurrency: 1, maxPending: 3 });
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => generator.generate('slider')),
    );
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    // One runs, three wait; the other six are turned away.
    expect(fulfilled).toHaveLength(4);
    expect(rejected).toHaveLength(6);
    for (const refusal of rejected) {
      expect(refusal.reason).toBeInstanceOf(KelidError);
    }
    expect(generator.pending).toBe(0);
    for (const type of ['slider', 'rotate', 'icons', 'swap', 'pair', 'shadow'] as const) {
      await expect(generator.generate(type)).resolves.toMatchObject({ type });
    }
    await generator.close();
  });

  it('supports custom background painters and per-type custom renderers', async () => {
    let customPainterCalls = 0;
    const solidPainter = (raster: Raster) => {
      customPainterCalls += 1;
      raster.fill([18, 34, 56]);
    };
    let customRendererCalls = 0;
    const generator = new PuzzleGenerator({
      painters: [solidPainter],
      replacePainters: true,
      renderers: {
        rotate: (rng) => {
          customRendererCalls += 1;
          return generateRotate(rng);
        },
      },
    });
    await generator.generate('slider');
    expect(customPainterCalls).toBe(1);
    const rotated = await generator.generate('rotate');
    expect(rotated.type).toBe('rotate');
    expect(customRendererCalls).toBe(1);
    await generator.close();
  });
});

describe('worker pool recovery', () => {
  const built = new URL('../dist/puzzle/worker.js', import.meta.url);

  it.skipIf(!existsSync(fileURLToPath(built)))(
    'replaces a worker that died, rejects only its job and keeps serving',
    async () => {
      const { PuzzleGenerator: Built } = (await import(
        new URL('../dist/puzzle/puzzle-generator.js', import.meta.url).href
      )) as { PuzzleGenerator: typeof PuzzleGenerator };
      const generator = new Built({ workers: 1 });
      expect(generator.workerCount).toBe(1);
      // Kill the worker the moment it gets its first job (as an out-of-memory crash would).
      const spy = vi.spyOn(Worker.prototype, 'postMessage').mockImplementationOnce(function (
        this: Worker,
      ) {
        void this.terminate();
      });
      try {
        await expect(generator.generate('slider')).rejects.toThrow();
        // The slot was released and a fresh worker is in the pool: the next job completes.
        const puzzle = await generator.generate('slider');
        expect(puzzle.image.length).toBeGreaterThan(0);
        expect(generator.workerCount).toBe(1);
      } finally {
        spy.mockRestore();
        await generator.close();
      }
    },
    20_000,
  );
});
