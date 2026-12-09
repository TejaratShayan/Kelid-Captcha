import { createHash } from 'node:crypto';
import type { PowChallenge } from './types.js';

/**
 * Proof of work (ALTCHA-style, SHA-256): the browser must find the secret integer `n` in
 * `[0, maxNumber]` whose digest `SHA-256(salt + decimal(n))` equals `challenge`. The server signs
 * the parameters (HMAC) and stores them, so a client cannot choose an easier problem. The
 * expected work is `maxNumber / 2` hashes; it only slows down scripted floods and is not a
 * security boundary on its own.
 */
export const POW_ALGORITHM = 'SHA-256';

/** Lowercase hex SHA-256 of `salt + decimal(number)`: the value a challenge commits to. */
export function powDigest(salt: string, number: number): string {
  return createHash('sha256').update(`${salt}${number}`).digest('hex');
}

/** True when `number` is the secret of the challenge (the server uses this to verify). */
export function checkPow(
  challenge: Pick<PowChallenge, 'salt' | 'challenge' | 'maxNumber'>,
  number: number,
): boolean {
  if (!Number.isInteger(number) || number < 0 || number > challenge.maxNumber) return false;
  return powDigest(challenge.salt, number) === challenge.challenge;
}

/** Brute-forces the secret (Node reference solver: tests and headless clients). */
export function solvePow(
  challenge: Pick<PowChallenge, 'salt' | 'challenge' | 'maxNumber'>,
): number | null {
  for (let number = 0; number <= challenge.maxNumber; number += 1) {
    if (powDigest(challenge.salt, number) === challenge.challenge) return number;
  }
  return null;
}

/**
 * Upper bound of the adaptive (risk-scaled) work: about 2.5M hashes expected, a few seconds on a
 * slow phone. The web client allows `maxNumber / 100` ms (at least 30 s) before it gives up.
 */
export const ADAPTIVE_POW_MAX = 5_000_000;
