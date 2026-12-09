import { parentPort, workerData } from 'node:worker_threads';
import type { KelidType } from '../types.js';
import { generateIcons, type PromptLocale } from './icons.js';
import { generatePair } from './pair.js';
import { generateRotate } from './rotate.js';
import { Rng } from './rng.js';
import { generateShadow } from './shadow.js';
import { generateSlider } from './slider.js';
import { DEFAULT_STYLE, type StyleProfile } from './style.js';
import { generateSwap } from './swap.js';
import type { GeneratedPuzzle } from './types.js';

interface WorkerConfig {
  readonly style?: StyleProfile;
  readonly locale?: PromptLocale;
}

interface WorkerRequest {
  readonly id: number;
  readonly type: KelidType;
}

const GENERATORS: Record<KelidType, (rng: Rng, locale: PromptLocale) => GeneratedPuzzle> = {
  slider: generateSlider,
  rotate: generateRotate,
  icons: (rng, locale) => generateIcons(rng, locale),
  swap: generateSwap,
  pair: generatePair,
  shadow: generateShadow,
};

const config = (workerData ?? {}) as WorkerConfig;
const style = config.style ?? DEFAULT_STYLE;
const locale = config.locale ?? 'en';

parentPort?.on('message', (message: WorkerRequest) => {
  try {
    const puzzle = GENERATORS[message.type](new Rng(style), locale);
    parentPort?.postMessage({ id: message.id, ok: true, puzzle });
  } catch (error) {
    parentPort?.postMessage({
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
