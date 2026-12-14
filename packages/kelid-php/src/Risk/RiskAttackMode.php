<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/** Deployment-wide attack switch. */
final readonly class RiskAttackMode
{
    /**
     * @param int|float $failuresThreshold failures in the last `windowMinutes` across the whole deployment that switch it on
     * @param int|float $windowMinutes
     * @param int|float $scoreBoost added to every score while under attack
     */
    public function __construct(
        public int|float $failuresThreshold,
        public int|float $windowMinutes,
        public int|float $scoreBoost,
    ) {}
}
