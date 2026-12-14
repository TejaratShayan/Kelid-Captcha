<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Random;

/** The operating system CSPRNG (`random_bytes` / `random_int`). */
final class SecureRandom implements RandomInterface
{
    public function bytes(int $length): string
    {
        return random_bytes($length);
    }

    public function int(int $min, int $max): int
    {
        return random_int($min, $max);
    }
}
