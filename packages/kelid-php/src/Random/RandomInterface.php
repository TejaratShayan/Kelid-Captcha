<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Random;

/**
 * Source of randomness for ids, salts, proof-of-work secrets and the choice of puzzle type.
 * Production code uses {@see SecureRandom}; tests inject a deterministic implementation.
 */
interface RandomInterface
{
    /** @param positive-int $length */
    public function bytes(int $length): string;

    /** Uniform integer in [$min, $max] (inclusive). */
    public function int(int $min, int $max): int;
}
