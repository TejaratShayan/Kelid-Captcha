// Deterministic Rng for the golden vectors: the only place determinism is wanted. The PHP side
// (tests/Support/SeededRng.php) implements exactly the same generator.
import { Rng } from '../../../kelid/dist/puzzle/index.js';

/** mulberry32: 32-bit state, one 32-bit output per call. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

export class SeededRng extends Rng {
  #next;
  constructor(seed, style, customPainters) {
    super(style, customPainters);
    this.#next = mulberry32(seed);
  }
  float() {
    return this.#next() / 0x1_0000_0000;
  }
  pixelNoise() {
    let state = this.#next() || 0x9e3779b9;
    return () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 0x1_0000_0000;
    };
  }
}
