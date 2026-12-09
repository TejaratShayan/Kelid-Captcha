// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { searchPow, solvePow, solveSliced } from '../src/pow.js';

const make = (salt: string, secret: number, maxNumber: number) => ({
  algorithm: 'SHA-256' as const,
  salt,
  challenge: createHash('sha256').update(`${salt}${secret}`).digest('hex'),
  maxNumber,
  signature: '0'.repeat(64),
});

describe('proof of work (browser solver)', () => {
  it('agrees with node:crypto for many salts and secrets, including 0 and long salts', () => {
    for (const [salt, secret] of [
      ['abc.1700000000.deadbeef', 4321],
      ['s', 0],
      ['x'.repeat(100), 9],
      ['é-ünïcode-سلام', 77],
      ['p'.repeat(55), 123456],
      ['q'.repeat(56), 99999],
    ] as const) {
      const challenge = make(salt, secret, 200_000);
      expect(searchPow(challenge, 0, challenge.maxNumber)).toBe(secret);
    }
  });

  it('searches only the range it is given and can be stopped', () => {
    const challenge = make('range', 500, 1000);
    expect(searchPow(challenge, 0, 499)).toBeNull();
    expect(searchPow(challenge, 500, 1000)).toBe(500);
    expect(searchPow(challenge, 0, 1000, () => true)).toBeNull();
  });

  it('is self-contained: its source runs on its own (this is what the inline worker does)', () => {
    const standalone = new Function(`return (${searchPow.toString()})`)() as typeof searchPow;
    const challenge = make('worker', 1234, 5000);
    expect(standalone(challenge, 0, 5000)).toBe(1234);
  });

  it('reports progress that only grows, stays below 1 until found, and ends at 1', async () => {
    const seen: number[] = [];
    expect(
      await solveSliced(make('progress', 95_000, 100_000), undefined, 30_000, (f) => seen.push(f)),
    ).toBe(95_000);
    expect(seen.length).toBeGreaterThan(2);
    for (let i = 1; i < seen.length; i += 1)
      expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1] ?? 0);
    expect(seen.slice(0, -1).every((f) => f < 1)).toBe(true);
    expect(seen.at(-1)).toBe(1);
  });

  it('solves in slices on the main thread when there is no worker, and respects abort', async () => {
    const challenge = make('sliced', 45_000, 50_000);
    expect(await solveSliced(challenge)).toBe(45_000);
    expect(await solvePow(challenge)).toBe(45_000);
    const controller = new AbortController();
    controller.abort();
    await expect(solveSliced(challenge, controller.signal)).rejects.toThrow();
    await expect(solveSliced(make('none', 1, 3), undefined)).resolves.toBe(1);
    await expect(
      solveSliced({ ...make('bad', 7, 100), challenge: '0'.repeat(64) }),
    ).rejects.toThrow(/No proof/);
  });

  it('falls back to main-thread slices if a blob worker errors asynchronously (strict CSP)', async () => {
    const originalWorker = globalThis.Worker;
    const originalRevoke = URL.revokeObjectURL;
    const originalCreate = URL.createObjectURL;
    let revoked = 0;
    URL.createObjectURL = () => 'blob:fake';
    URL.revokeObjectURL = () => {
      revoked += 1;
    };
    class FailingWorker {
      onerror: ((ev: Event) => void) | null = null;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      postMessage(): void {
        setTimeout(() => this.onerror?.(new Event('error')), 0);
      }
      terminate(): void {}
    }
    globalThis.Worker = FailingWorker as unknown as typeof Worker;
    try {
      const challenge = make('csp', 123, 500);
      expect(await solvePow(challenge)).toBe(123);
      expect(revoked).toBeGreaterThan(0);
    } finally {
      globalThis.Worker = originalWorker;
      URL.revokeObjectURL = originalRevoke;
      URL.createObjectURL = originalCreate;
    }
  });
});
