import { existsSync } from 'node:fs';
import { setImmediate as yieldToEventLoop } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { KelidType } from '../types.js';
import { KelidError } from '../types.js';
import type { Painter } from './families.js';
import { generateGobang } from './gobang.js';
import { generateIcons, type PromptLocale } from './icons.js';
import { generateKeypath } from './keypath.js';
import { generateOdd } from './odd.js';
import { generatePair } from './pair.js';
import { generateRing } from './ring.js';
import { generateRotate } from './rotate.js';
import { Rng, type RngCustomPainters } from './rng.js';
import { generateScale } from './scale.js';
import { generateShadow } from './shadow.js';
import { generateSlider } from './slider.js';
import { DEFAULT_STYLE, type StyleProfile } from './style.js';
import { generateSwap } from './swap.js';
import type { GeneratedPuzzle } from './types.js';

/** Custom puzzle renderer function for overriding a built-in puzzle type. */
export type PuzzleRenderer = (
  rng: Rng,
  locale: PromptLocale,
) => GeneratedPuzzle | Promise<GeneratedPuzzle>;

export interface PuzzleGeneratorOptions {
  /** Max generations running at once (default 1, or `workers` when workers > 0). */
  readonly concurrency?: number;
  /** Max requests allowed to wait in the queue before refusing with `busy` (default 24). */
  readonly maxPending?: number;
  /**
   * Optional `node:worker_threads` pool size to keep puzzle rendering off the main event loop.
   * Falls back to the main thread when 0/omitted, when custom `painters`/`renderers` are supplied
   * (functions cannot be cloned across threads), or when running uncompiled TypeScript directly.
   */
  readonly workers?: number;
  readonly style?: StyleProfile;
  readonly locale?: PromptLocale;
  /** Additional or replacement background scene painters. */
  readonly painters?: readonly Painter[];
  /** When true, only `painters` are used for backgrounds instead of mixing with built-in scenes. */
  readonly replacePainters?: boolean;
  /** Override any built-in puzzle type with your own generator function. */
  readonly renderers?: Partial<Record<KelidType, PuzzleRenderer>>;
}

interface WorkerResponse {
  readonly id: number;
  readonly ok: boolean;
  readonly puzzle?: GeneratedPuzzle;
  readonly error?: string;
}

interface PoolWorker {
  readonly worker: Worker;
  busy: boolean;
}

const GENERATORS: Record<KelidType, (rng: Rng, locale: PromptLocale) => GeneratedPuzzle> = {
  slider: generateSlider,
  rotate: generateRotate,
  icons: (rng, locale) => generateIcons(rng, locale),
  swap: generateSwap,
  pair: generatePair,
  shadow: generateShadow,
  ring: generateRing,
  gobang: generateGobang,
  odd: generateOdd,
  scale: generateScale,
  keypath: generateKeypath,
};

/**
 * Draws puzzle images. Generation is CPU work (a few milliseconds each), so a flood of challenge
 * requests must not be able to starve everything else:
 *  - at most `concurrency` generations are in flight (default 1), the rest wait in a bounded queue;
 *  - optionally runs on a `node:worker_threads` pool (`workers > 0`) to keep the event loop free;
 *  - supports custom `painters` and per-type `renderers` so applications can easily customise or
 *    override puzzle visuals while keeping Kelid's verification, PoW, trace check and risk engine.
 */
export class PuzzleGenerator {
  #active = 0;
  readonly #waiting: (() => void)[] = [];
  readonly #concurrency: number;
  readonly #maxPending: number;
  readonly #style: StyleProfile;
  readonly #locale: PromptLocale;
  readonly #customPainters: RngCustomPainters | undefined;
  readonly #renderers: Partial<Record<KelidType, PuzzleRenderer>> | undefined;
  readonly #pool: PoolWorker[] = [];
  #nextJobId = 1;
  #workerUrl: URL | undefined;
  /** Replacement workers still allowed, so a worker that dies on start cannot loop forever. */
  #respawnBudget = 10;
  #closed = false;

  constructor(options: PuzzleGeneratorOptions = {}) {
    this.#style = options.style ?? DEFAULT_STYLE;
    this.#locale = options.locale ?? 'en';
    this.#maxPending = options.maxPending ?? 24;
    this.#renderers = options.renderers;
    this.#customPainters =
      options.painters !== undefined && options.painters.length > 0
        ? { painters: options.painters, replacePainters: options.replacePainters }
        : undefined;

    const wantWorkers = Math.max(0, Math.floor(options.workers ?? 0));
    const canUseWorkers =
      wantWorkers > 0 &&
      this.#customPainters === undefined &&
      (this.#renderers === undefined || Object.keys(this.#renderers).length === 0);

    if (canUseWorkers) {
      const workerUrl = new URL('./worker.js', import.meta.url);
      if (existsSync(fileURLToPath(workerUrl))) {
        this.#workerUrl = workerUrl;
        for (let i = 0; i < wantWorkers; i += 1) this.#spawn();
      }
    }
    this.#concurrency = options.concurrency ?? (this.#pool.length > 0 ? this.#pool.length : 1);
  }

  async generate(type: KelidType): Promise<GeneratedPuzzle> {
    await this.#acquire();
    try {
      const customRenderer = this.#renderers?.[type];
      if (customRenderer !== undefined) {
        await yieldToEventLoop();
        return await customRenderer(new Rng(this.#style, this.#customPainters), this.#locale);
      }
      if (this.#pool.length > 0 && !this.#closed) {
        const slot = this.#pool.find((entry) => !entry.busy);
        if (slot !== undefined) {
          return await this.#runInWorker(slot, type);
        }
      }
      await yieldToEventLoop();
      return GENERATORS[type](new Rng(this.#style, this.#customPainters), this.#locale);
    } finally {
      this.#release();
    }
  }

  /** Jobs waiting for a slot (tests and metrics). */
  get pending(): number {
    return this.#waiting.length;
  }

  /** Active worker thread count (0 when running on the main thread). */
  get workerCount(): number {
    return this.#pool.length;
  }

  /** Terminates any background worker threads. Safe to call multiple times. */
  async close(): Promise<void> {
    this.#closed = true;
    const workers = this.#pool.splice(0, this.#pool.length);
    await Promise.all(workers.map(({ worker }) => worker.terminate()));
  }

  /** Starts one pool worker; a worker that errors or exits is dropped and replaced. */
  #spawn(): void {
    if (this.#workerUrl === undefined) return;
    const worker = new Worker(this.#workerUrl, {
      workerData: { style: this.#style, locale: this.#locale },
    });
    // Never keep the Node.js process alive just because idle workers exist.
    worker.unref();
    const slot: PoolWorker = { worker, busy: false };
    this.#pool.push(slot);
    let dead = false;
    const onDead = (): void => {
      if (dead) return;
      dead = true;
      const index = this.#pool.indexOf(slot);
      if (index >= 0) this.#pool.splice(index, 1);
      void worker.terminate().catch(() => undefined);
      if (!this.#closed && this.#respawnBudget > 0) {
        this.#respawnBudget -= 1;
        try {
          this.#spawn();
        } catch {
          // No replacement: the pool shrinks, and with it empty generation runs on the main thread.
        }
      }
    };
    // A pending job also listens (see `#runInWorker`) and rejects; this only repairs the pool.
    worker.on('error', onDead);
    worker.on('exit', onDead);
  }

  #runInWorker(slot: PoolWorker, type: KelidType): Promise<GeneratedPuzzle> {
    slot.busy = true;
    const id = this.#nextJobId++;
    return new Promise<GeneratedPuzzle>((resolve, reject) => {
      const cleanup = (): void => {
        slot.busy = false;
        slot.worker.off('message', onMessage);
        slot.worker.off('error', onError);
        slot.worker.off('exit', onExit);
      };
      const onMessage = (msg: WorkerResponse): void => {
        if (msg.id !== id) return;
        cleanup();
        if (msg.ok && msg.puzzle !== undefined) {
          // Buffers transferred across worker_threads arrive as Uint8Array; wrap as Buffer.
          resolve({
            ...msg.puzzle,
            image: Buffer.from(msg.puzzle.image),
            ...(msg.puzzle.piece !== undefined && { piece: Buffer.from(msg.puzzle.piece) }),
          });
        } else {
          reject(new Error(msg.error ?? 'Worker puzzle generation failed'));
        }
      };
      const onError = (error: Error): void => {
        cleanup();
        reject(error);
      };
      const onExit = (code: number): void => {
        cleanup();
        reject(new Error(`Puzzle worker exited (code ${String(code)})`));
      };
      slot.worker.on('exit', onExit);
      slot.worker.on('message', onMessage);
      slot.worker.on('error', onError);
      slot.worker.postMessage({ id, type });
    });
  }

  #acquire(): Promise<void> {
    if (this.#active < this.#concurrency) {
      this.#active += 1;
      return Promise.resolve();
    }
    if (this.#waiting.length >= this.#maxPending) {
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
