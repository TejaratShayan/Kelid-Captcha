import { setImmediate as yieldToEventLoop } from 'node:timers/promises';
import type { KelidType } from '../types.js';
import { KelidError } from '../types.js';
import { generateIcons, type PromptLocale } from './icons.js';
import { DEFAULT_STYLE, type StyleProfile } from './style.js';
import { generatePair } from './pair.js';
import { generateRotate } from './rotate.js';
import { Rng } from './rng.js';
import { generateShadow } from './shadow.js';
import { generateSlider } from './slider.js';
import { generateSwap } from './swap.js';
import type { GeneratedPuzzle } from './types.js';

const GENERATORS: Record<KelidType, (rng: Rng, locale: PromptLocale) => GeneratedPuzzle> = {
  slider: generateSlider,
  rotate: generateRotate,
  icons: (rng, locale) => generateIcons(rng, locale),
  swap: generateSwap,
  pair: generatePair,
  shadow: generateShadow,
};

/**
 * Draws puzzle images. Generation is CPU work on the event loop (a few milliseconds each), so a
 * flood of challenge requests must not be able to starve everything else:
 *  - at most `concurrency` generations are in flight (default 1), the rest wait in a bounded queue;
 *  - before each generation the loop is yielded to, so queued work interleaves with other requests;
 *  - when the queue is full the request is refused with a `busy` error (answer 429 + `Retry-After`) instead of piling up.
 * The per-IP rate limit of the challenge endpoint (see `createRateLimiter`) stays in front of this.
 */
export class PuzzleGenerator {
  #active = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(
    private readonly options: {
      readonly concurrency: number;
      readonly maxPending: number;
      readonly style?: StyleProfile;
      readonly locale?: PromptLocale;
    } = {
      concurrency: 1,
      maxPending: 24,
    },
  ) {}

  async generate(type: KelidType): Promise<GeneratedPuzzle> {
    await this.#acquire();
    try {
      await yieldToEventLoop();
      return GENERATORS[type](
        new Rng(this.options.style ?? DEFAULT_STYLE),
        this.options.locale ?? 'en',
      );
    } finally {
      this.#release();
    }
  }

  /** Jobs waiting for a slot (tests and metrics). */
  get pending(): number {
    return this.#waiting.length;
  }

  #acquire(): Promise<void> {
    if (this.#active < this.options.concurrency) {
      this.#active += 1;
      return Promise.resolve();
    }
    if (this.#waiting.length >= this.options.maxPending) {
      return Promise.reject(new KelidError('Puzzle generator is busy', 'busy', 2));
    }
    // The slot is handed over directly by `#release`, so `#active` never drops in between.
    return new Promise((resolve) => this.#waiting.push(resolve));
  }

  #release(): void {
    const next = this.#waiting.shift();
    if (next === undefined) this.#active -= 1;
    else next();
  }
}
