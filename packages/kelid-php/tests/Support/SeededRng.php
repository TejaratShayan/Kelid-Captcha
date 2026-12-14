<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use Closure;
use TejaratShayan\Kelid\Puzzle\CustomPainters;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\StyleProfile;

/** Deterministic Rng (mulberry32), identical to tools/lib/seeded-rng.mjs. */
final class SeededRng extends Rng
{
    private int $state;

    public function __construct(int $seed, ?StyleProfile $style = null, ?CustomPainters $custom = null)
    {
        parent::__construct($style, $custom);
        $this->state = $seed & 0xFFFFFFFF;
    }

    private function next(): int
    {
        $this->state = ($this->state + 0x6D2B79F5) & 0xFFFFFFFF;
        $a = Num::int32($this->state);
        $t = Num::imul($a ^ ($a >> 15 & 0x1FFFF), 1 | $a);
        $t = Num::int32(($t + Num::imul($t ^ (($t & 0xFFFFFFFF) >> 7), 61 | $t)) ^ $t);

        return ($t ^ (($t & 0xFFFFFFFF) >> 14)) & 0xFFFFFFFF;
    }

    public function float(): float
    {
        return $this->next() / 4294967296.0;
    }

    public function pixelNoise(): Closure
    {
        $state = $this->next() ?: 0x9E3779B9;

        return static function () use (&$state): float {
            $state ^= ($state << 13) & 0xFFFFFFFF;
            $state ^= $state >> 17;
            $state ^= ($state << 5) & 0xFFFFFFFF;

            return $state / 4294967296.0;
        };
    }
}
