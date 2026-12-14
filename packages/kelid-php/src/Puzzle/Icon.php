<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * One icon to draw: its shape and its colour.
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 */
final readonly class Icon
{
    /**
     * @param Rgb $color
     */
    public function __construct(
        public IconKind $kind,
        public array $color,
    ) {}
}
