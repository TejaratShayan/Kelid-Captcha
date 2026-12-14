<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Pow;

/**
 * Proof of work (ALTCHA-style, SHA-256): the browser must find the secret integer `n` in
 * `[0, maxNumber]` whose digest `SHA-256(salt + decimal(n))` equals `challenge`. The server signs the
 * parameters (HMAC) and stores them, so a client cannot choose an easier problem. The expected work
 * is `maxNumber / 2` hashes; it only slows down scripted floods and is not a security boundary on
 * its own.
 */
final class ProofOfWork
{
    public const ALGORITHM = 'SHA-256';

    /**
     * Upper bound of the adaptive (risk-scaled) work: about 2.5M hashes expected, a few seconds on
     * a slow phone.
     */
    public const ADAPTIVE_MAX = 5_000_000;

    /** Largest difficulty the server accepts. */
    public const HARD_MAX = 50_000_000;

    private function __construct() {}

    /** Lowercase hex SHA-256 of `$salt . decimal($number)`: the value a challenge commits to. */
    public static function digest(string $salt, int $number): string
    {
        return hash('sha256', $salt . $number);
    }

    /** True when `$number` is the secret of the challenge (the server uses this to verify). */
    public static function check(string $salt, string $challenge, int $maxNumber, int $number): bool
    {
        if ($number < 0 || $number > $maxNumber) {
            return false;
        }

        return hash_equals($challenge, self::digest($salt, $number));
    }

    /** Brute-forces the secret (reference solver for tests and headless clients). */
    public static function solve(string $salt, string $challenge, int $maxNumber): ?int
    {
        for ($number = 0; $number <= $maxNumber; ++$number) {
            if (hash_equals($challenge, self::digest($salt, $number))) {
                return $number;
            }
        }

        return null;
    }

    /** HMAC over the parameters (hex), as the Node server signs them. */
    public static function signature(string $secret, string $salt, string $challenge, int $maxNumber): string
    {
        return hash_hmac('sha256', self::ALGORITHM . '.' . $salt . '.' . $challenge . '.' . $maxNumber, $secret);
    }
}
