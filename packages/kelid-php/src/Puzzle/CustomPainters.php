<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use Closure;

/**
 * Additional (or replacement) background scene painters, so applications can brand the pictures
 * while keeping the verification, proof of work, motion check and risk engine intact.
 *
 * A painter has the signature `function (Raster $raster, Rng $rng, list<Rgb> $palette): void`.
 */
final readonly class CustomPainters
{
    /**
     * @param list<Closure(Raster, Rng, list<array{int|float, int|float, int|float}>): void> $painters
     */
    public function __construct(
        public array $painters,
        public bool $replacePainters = false,
    ) {}
}
