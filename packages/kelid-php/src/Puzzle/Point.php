<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/** A point in image pixels. */
final readonly class Point
{
    public function __construct(
        public float $x,
        public float $y,
    ) {}
}
