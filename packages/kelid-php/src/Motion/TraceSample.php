<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Motion;

/**
 * One pointer (or key) sample: `t` is milliseconds since the first sample, `x` and `y` are in image
 * pixels (the natural size of the picture, whatever size it is displayed at).
 */
final readonly class TraceSample
{
    public function __construct(
        public int $t,
        public float $x,
        public float $y,
    ) {}
}
