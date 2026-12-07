import type { TraceSample } from '../src/types.js';

/** Deterministic pseudo-random numbers so fixtures are repeatable. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

/**
 * A believable drag from `fromX` to `toX`: minimum-jerk speed profile (slow-fast-slow), irregular
 * 14-19 ms sampling and a wobbling y (from `fromY` to `toY` for a 2D drag), like a hand with a mouse or finger.
 */
export function humanDrag(
  fromX: number,
  toX: number,
  options: { durationMs?: number; seed?: number; y?: number; fromY?: number; toY?: number } = {},
): TraceSample[] {
  const random = seeded(options.seed ?? 7);
  const duration = options.durationMs ?? 900;
  const samples: TraceSample[] = [];
  const fromY = options.fromY ?? options.y ?? 80;
  const toY = options.toY ?? options.y ?? 80;
  const baseY = (progress: number): number => fromY + (toY - fromY) * progress;
  let t = 0;
  let wobble = 0;
  while (t < duration) {
    const tau = t / duration;
    const progress = 10 * tau ** 3 - 15 * tau ** 4 + 6 * tau ** 5;
    wobble += (random() - 0.5) * 1.6;
    samples.push({
      t: Math.round(t),
      x: Math.round((fromX + (toX - fromX) * progress) * 10) / 10,
      y: Math.round((baseY(progress) + wobble) * 10) / 10,
    });
    t += 14 + random() * 5;
  }
  samples.push({ t: duration, x: toX, y: Math.round((baseY(1) + wobble) * 10) / 10 });
  return samples;
}

/** Taps with human-ish gaps (about 0.7 - 1.4 s apart). */
export function humanTaps(points: readonly { x: number; y: number }[], seed = 3): TraceSample[] {
  const random = seeded(seed);
  let t = 600;
  return points.map((point) => {
    t += 700 + Math.round(random() * 700);
    return { t, x: point.x, y: point.y };
  });
}

/** What a naive script sends: linear interpolation at a fixed rate and a constant speed. */
export function linearScript(fromX: number, toX: number, steps = 20, stepMs = 25): TraceSample[] {
  return Array.from({ length: steps + 1 }, (_, index) => ({
    t: index * stepMs,
    x: fromX + ((toX - fromX) * index) / steps,
    y: 80,
  }));
}
