<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use InvalidArgumentException;
use LogicException;
use TejaratShayan\Kelid\Random\RandomInterface;

/**
 * Deterministic {@see RandomInterface} for tests and for the cross-implementation vectors: a
 * SHA-256 counter stream, so equal seeds give equal ids, salts and proof-of-work secrets.
 */
final class FixedRandom implements RandomInterface
{
    private int $counter = 0;

    public function __construct(private readonly string $seed = 'kelid-fixed-random') {}

    public function bytes(int $length): string
    {
        $out = '';
        while (strlen($out) < $length) {
            $out .= hash('sha256', $this->seed . '/' . $this->counter++, true);
        }

        return substr($out, 0, $length);
    }

    public function int(int $min, int $max): int
    {
        if ($min > $max) {
            throw new InvalidArgumentException('min must not exceed max');
        }
        $span = $max - $min + 1;
        $value = unpack('J', $this->bytes(8));
        if ($value === false) {
            throw new LogicException('unpack failed');
        }
        /** @var int $raw */
        $raw = $value[1];

        return $min + (int) (($raw & PHP_INT_MAX) % $span);
    }
}
