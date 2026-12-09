import { randomBytes } from 'node:crypto';
import type { Painter } from './families.js';
import { DEFAULT_STYLE, type StyleProfile } from './style.js';

const POOL_BYTES = 1024;

export interface RngCustomPainters {
  readonly painters?: readonly Painter[];
  readonly replacePainters?: boolean;
}

/**
 * Random source of one puzzle. Every layout decision (positions, colours, shapes, rotation,
 * decoys, the answer itself) is drawn from the CSPRNG, so nothing about a puzzle is predictable
 * from another one. The bytes come from a small pool to keep generation fast; `pixelNoise`
 * derives a cheap per-pixel stream from a fresh CSPRNG seed (grain is texture only, never
 * layout or answer).
 */
export class Rng {
  #pool = randomBytes(POOL_BYTES);
  #at = 0;

  /** The look of this installation (see `StyleProfile`); the default is the neutral style. */
  constructor(
    readonly style: StyleProfile = DEFAULT_STYLE,
    readonly customPainters?: RngCustomPainters,
  ) {}

  /** Uniform float in [0, 1) with 32 bits of resolution. */
  float(): number {
    if (this.#at + 4 > this.#pool.length) {
      this.#pool = randomBytes(POOL_BYTES);
      this.#at = 0;
    }
    const value = this.#pool.readUInt32BE(this.#at);
    this.#at += 4;
    return value / 0x1_0000_0000;
  }

  between(min: number, max: number): number {
    return min + this.float() * (max - min);
  }

  /** Integer in [min, max] (inclusive). */
  int(min: number, max: number): number {
    return min + Math.floor(this.float() * (max - min + 1));
  }

  chance(probability: number): boolean {
    return this.float() < probability;
  }

  /** Picks by relative weight (weights are positive). */
  weighted<T>(items: readonly T[], weight: (item: T) => number): T {
    const total = items.reduce((sum, item) => sum + weight(item), 0);
    let at = this.float() * total;
    for (const item of items) {
      at -= weight(item);
      if (at < 0) return item;
    }
    return items[items.length - 1] as T;
  }

  /** Uniform float in a range. */
  range(range: readonly [number, number]): number {
    return this.between(range[0], range[1]);
  }

  pick<T>(items: readonly T[]): T {
    const item = items[Math.floor(this.float() * items.length)];
    if (item === undefined) throw new Error('pick from an empty list');
    return item;
  }

  /** Fisher-Yates shuffle into a new array. */
  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = this.int(0, index);
      [copy[index], copy[other]] = [copy[other] as T, copy[index] as T];
    }
    return copy;
  }

  /** A fast deterministic stream (xorshift32) seeded from the CSPRNG: texture grain only. */
  pixelNoise(): () => number {
    let state = randomBytes(4).readUInt32BE() || 0x9e3779b9;
    return () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 0x1_0000_0000;
    };
  }
}
