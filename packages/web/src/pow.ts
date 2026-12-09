import type { PowChallenge } from './types.js';

/**
 * Searches `[from, to]` for the secret number whose SHA-256 digest of `salt + decimal(n)` equals
 * `challenge.challenge`. Returns it, or `null` when the range holds no solution or `shouldStop`
 * (polled every 4096 iterations) says to give up.
 *
 * IMPORTANT: this function must stay completely self-contained (no outer references): it is
 * serialised with `toString()` into a Blob worker, so no extra file has to be hosted. Hashing is
 * a hand-written SHA-256 on one reused buffer, because `crypto.subtle.digest` is asynchronous
 * and about ten times slower per call.
 */
export function searchPow(
  challenge: Pick<PowChallenge, 'salt' | 'challenge' | 'maxNumber'>,
  from: number,
  to: number,
  shouldStop?: () => boolean,
): number | null {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const w = new Uint32Array(64);
  const state = new Uint32Array(8);
  const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

  const prefix = new TextEncoder().encode(challenge.salt);
  // Message = salt + the digits of the largest number, padded to whole 64-byte blocks.
  const maxLength = prefix.length + String(Math.max(0, challenge.maxNumber)).length;
  const blocks = Math.ceil((maxLength + 9) / 64);
  const message = new Uint8Array(blocks * 64);
  message.set(prefix);
  const view = new DataView(message.buffer);

  const target = new Uint32Array(8);
  for (let i = 0; i < 8; i += 1)
    target[i] = parseInt(challenge.challenge.slice(i * 8, i * 8 + 8), 16);

  const last = Math.min(to, challenge.maxNumber);
  for (let number = Math.max(0, from); number <= last; number += 1) {
    if ((number & 0xfff) === 0 && shouldStop?.() === true) return null;
    // Decimal digits written in place, then the SHA-256 padding.
    let length = prefix.length;
    if (number === 0) message[length++] = 48;
    else {
      let digits = 0;
      for (let rest = number; rest > 0; rest = (rest / 10) | 0) digits += 1;
      let rest = number;
      for (let i = digits - 1; i >= 0; i -= 1) {
        message[length + i] = 48 + (rest % 10);
        rest = (rest / 10) | 0;
      }
      length += digits;
    }
    const total = Math.ceil((length + 9) / 64) * 64;
    message[length] = 0x80;
    message.fill(0, length + 1, total);
    view.setUint32(total - 8, Math.floor((length * 8) / 0x100000000));
    view.setUint32(total - 4, (length * 8) >>> 0);

    state.set([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
      0x5be0cd19,
    ]);
    for (let offset = 0; offset < total; offset += 64) {
      for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4);
      for (let i = 16; i < 64; i += 1) {
        const a = w[i - 15] as number;
        const b = w[i - 2] as number;
        const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
        const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
        w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) | 0;
      }
      let a = state[0] as number;
      let b = state[1] as number;
      let c = state[2] as number;
      let d = state[3] as number;
      let e = state[4] as number;
      let f = state[5] as number;
      let g = state[6] as number;
      let h = state[7] as number;
      for (let i = 0; i < 64; i += 1) {
        const t1 =
          (h +
            (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) +
            ((e & f) ^ (~e & g)) +
            (K[i] as number) +
            (w[i] as number)) |
          0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g;
        g = f;
        f = e;
        e = (d + t1) | 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) | 0;
      }
      state[0] = ((state[0] as number) + a) | 0;
      state[1] = ((state[1] as number) + b) | 0;
      state[2] = ((state[2] as number) + c) | 0;
      state[3] = ((state[3] as number) + d) | 0;
      state[4] = ((state[4] as number) + e) | 0;
      state[5] = ((state[5] as number) + f) | 0;
      state[6] = ((state[6] as number) + g) | 0;
      state[7] = ((state[7] as number) + h) | 0;
    }
    let match = true;
    for (let i = 0; i < 8; i += 1) {
      if ((state[i] as number) >>> 0 !== target[i]) {
        match = false;
        break;
      }
    }
    if (match) return number;
  }
  return null;
}

export class PowFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PowFailedError';
  }
}

const TIMEOUT_MS = 30_000;
/** Time budget for a challenge: 30 s, or more for a large search (assumes >= 100k hashes/s), at most 2 min. */
export function powDeadlineMs(maxNumber: number): number {
  return Math.min(120_000, Math.max(TIMEOUT_MS, Math.ceil(maxNumber / 100)));
}
const SLICE = 20_000;

function abortReason(signal: AbortSignal | undefined): Error {
  const reason: unknown = signal?.reason;
  return reason instanceof Error ? reason : new DOMException('Aborted', 'AbortError');
}

/**
 * Progress of the search, 0..1. The number sits at a random place in the range, so the search
 * usually ends before the whole range was tried: the progress then jumps to 1.
 */
export type ProgressCallback = (fraction: number) => void;
/** Progress never claims "done" before the number was found. */
const PROGRESS_BEFORE_FOUND = 0.99;
/** Hashes a worker tries between two progress reports. */
const WORKER_CHUNK = 2_000;

/** Main-thread fallback: searches in slices and yields to the event loop between them. */
export async function solveSliced(
  challenge: PowChallenge,
  signal?: AbortSignal,
  deadlineMs = TIMEOUT_MS,
  onProgress?: ProgressCallback,
): Promise<number> {
  const started = Date.now();
  const total = challenge.maxNumber + 1;
  for (let from = 0; from <= challenge.maxNumber; from += SLICE) {
    if (signal?.aborted === true) throw abortReason(signal);
    if (Date.now() - started > deadlineMs) throw new PowFailedError('Proof of work timed out');
    const found = searchPow(challenge, from, from + SLICE - 1);
    if (found !== null) {
      onProgress?.(1);
      return found;
    }
    onProgress?.(Math.min(PROGRESS_BEFORE_FOUND, (from + SLICE) / total));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new PowFailedError('No proof of work solution');
}

/**
 * Proof of work off the UI thread: the range is split across a few inline (Blob) workers, the
 * first to find the number wins and the rest are terminated. No extra file has to be served.
 * Falls back to time-sliced work on the main thread where workers or Blob URLs are unavailable
 * (strict CSP without `worker-src blob:`, old webviews, tests). Always bounded by a timeout, and
 * every worker is terminated when the caller aborts.
 */
export function solvePow(
  challenge: PowChallenge,
  signal?: AbortSignal,
  onProgress?: ProgressCallback,
): Promise<number> {
  if (signal?.aborted === true) return Promise.reject(abortReason(signal));
  const sliced = (): Promise<number> =>
    solveSliced(challenge, signal, powDeadlineMs(challenge.maxNumber), onProgress);
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return sliced();
  }
  const count = Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));
  // Each worker searches its part in chunks and reports how much it tried after every chunk.
  const source = `const search=${searchPow.toString()};self.onmessage=(e)=>{const d=e.data;for(let f=d.from;f<=d.to;f+=d.chunk){const t=Math.min(d.to,f+d.chunk-1);const n=search(d.challenge,f,t);if(n!==null){self.postMessage({number:n});return}self.postMessage({tried:t-f+1})}self.postMessage({number:null})};`;
  let url: string | undefined;
  const workers: Worker[] = [];
  try {
    url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    for (let i = 0; i < count; i += 1) workers.push(new Worker(url));
  } catch {
    for (const worker of workers) worker.terminate();
    if (url !== undefined) URL.revokeObjectURL(url);
    return sliced();
  }
  const workerUrl = url;
  return new Promise<number>((resolve, reject) => {
    let pending = count;
    let settled = false;
    const finish = (settle: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      for (const worker of workers) worker.terminate();
      URL.revokeObjectURL(workerUrl);
      settle();
    };
    const onAbort = (): void => finish(() => reject(abortReason(signal)));
    const timer = setTimeout(
      () => finish(() => reject(new PowFailedError('Proof of work timed out'))),
      powDeadlineMs(challenge.maxNumber),
    );
    if (signal?.aborted === true) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const total = challenge.maxNumber + 1;
    const size = Math.ceil(total / count);
    let tried = 0;
    workers.forEach((worker, index) => {
      worker.onmessage = (event: MessageEvent<{ number?: number | null; tried?: number }>) => {
        if (event.data.tried !== undefined) {
          tried += event.data.tried;
          if (!settled) onProgress?.(Math.min(PROGRESS_BEFORE_FOUND, tried / total));
          return;
        }
        const found = event.data.number ?? null;
        if (found !== null) {
          finish(() => {
            onProgress?.(1);
            resolve(found);
          });
        } else if ((pending -= 1) === 0) {
          finish(() => reject(new PowFailedError('No proof of work solution')));
        }
      };
      worker.onerror = () =>
        finish(() => {
          // Strict CSP can block blob: workers asynchronously via error event: fall back to slices.
          sliced().then(resolve, reject);
        });
      worker.postMessage({
        challenge,
        from: index * size,
        to: Math.min(challenge.maxNumber, (index + 1) * size - 1),
        chunk: WORKER_CHUNK,
      });
    });
  });
}
