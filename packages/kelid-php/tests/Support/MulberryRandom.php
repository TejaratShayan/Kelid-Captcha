<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Random\RandomInterface;

/**
 * The twin of the seeded `crypto.randomBytes` / `crypto.randomInt` replacement in
 * tools/vectors-gate.mjs (a mulberry32 stream): equal seeds give the very same challenge ids,
 * salts, proof-of-work secrets and type choices as the Node server in the gate vectors.
 */
final class MulberryRandom implements RandomInterface
{
    private int $state;

    public function __construct(int $seed)
    {
        $this->state = $seed & 0xFFFFFFFF;
    }

    /** Restarts the stream (the vectors do this after a configuration error, see tools/vectors-gate.mjs). */
    public function reseed(int $seed): void
    {
        $this->state = $seed & 0xFFFFFFFF;
    }

    public function bytes(int $length): string
    {
        $out = '';
        for ($i = 0; $i < $length; ++$i) {
            $out .= chr((int) floor($this->next() * 256));
        }

        return $out;
    }

    public function int(int $min, int $max): int
    {
        $span = $max - $min + 1;
        $limit = intdiv(4294967296, $span) * $span;
        do {
            $value = (int) floor($this->next() * 4294967296.0);
        } while ($value >= $limit);

        return $min + $value % $span;
    }

    private function next(): float
    {
        $this->state = ($this->state + 0x6D2B79F5) & 0xFFFFFFFF;
        $a = Num::int32($this->state);
        $t = Num::imul($a ^ ($a >> 15 & 0x1FFFF), 1 | $a);
        $t = Num::int32(($t + Num::imul($t ^ (($t & 0xFFFFFFFF) >> 7), 61 | $t)) ^ $t);

        return (($t ^ (($t & 0xFFFFFFFF) >> 14)) & 0xFFFFFFFF) / 4294967296.0;
    }
}
