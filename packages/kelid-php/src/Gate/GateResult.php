<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Gate;

use TejaratShayan\Kelid\Risk\RiskAssessment;
use TejaratShayan\Kelid\Risk\RiskLevel;

/** An attempt that was let through. */
final readonly class GateResult
{
    /**
     * @param RiskLevel $level what was required before the attempt was let through (`Allow`, or a
     *                         level that was satisfied)
     * @param RiskAssessment $assessment the score and reasons (for logs; never show them to clients)
     * @param bool $cleared a solved-puzzle clearance replaced the puzzle
     */
    public function __construct(
        public RiskLevel $level,
        public RiskAssessment $assessment,
        public bool $cleared,
    ) {}
}
