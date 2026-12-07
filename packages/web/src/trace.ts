import type { TraceSample } from './types.js';

/** Most samples of one trace (the server refuses more). */
export const MAX_TRACE_SAMPLES = 400;

/**
 * Records the interaction behind an answer: pointer (or key) samples with time relative to the
 * first one, in the picture's own pixels. Bounded: beyond the limit the newest sample replaces the
 * previous one, so memory is fixed whatever the user does and the end of the gesture is kept.
 */
export class TraceRecorder {
  readonly #samples: TraceSample[] = [];
  #origin: number | undefined;

  reset(): void {
    this.#samples.length = 0;
    this.#origin = undefined;
  }

  /** Adds a sample taken at `now` (milliseconds, e.g. `event.timeStamp`). */
  add(x: number, y: number, now: number): void {
    this.#origin ??= now;
    const sample: TraceSample = {
      t: Math.max(0, Math.round(now - this.#origin)),
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
    };
    if (this.#samples.length >= MAX_TRACE_SAMPLES) this.#samples[this.#samples.length - 1] = sample;
    else this.#samples.push(sample);
  }

  /** Drops the newest sample (the user undid the last tap). */
  pop(): void {
    this.#samples.pop();
  }

  get length(): number {
    return this.#samples.length;
  }

  snapshot(): TraceSample[] {
    return this.#samples.map((sample) => ({ ...sample }));
  }
}

/** Clockwise angle in degrees of the point (x, y) around (cx, cy), screen coordinates. */
export function angleAround(cx: number, cy: number, x: number, y: number): number {
  return (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
}
