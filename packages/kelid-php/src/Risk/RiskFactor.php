<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/** A factor contributes `min(cap, units * perUnit)` points to the risk score. */
final readonly class RiskFactor
{
    public function __construct(
        public int|float $perUnit,
        public int|float $cap,
    ) {}
}
