<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/** Score bands: `allow` below `pow`, `pow` from `pow`, `captcha` from `captcha`, `block` from `block`. */
final readonly class RiskThresholds
{
    public function __construct(
        public int|float $pow,
        public int|float $captcha,
        public int|float $block,
    ) {}
}
