<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/** The result of scoring one attempt. */
final readonly class RiskAssessment
{
    /**
     * @param list<string> $reasons names of the contributing factors: for logs and metrics only, never send them to clients
     * @param bool $underAttack the deployment-wide failure rate crossed the attack threshold
     * @param bool $degraded the store was unavailable: the score was computed without counters (plus a penalty)
     */
    public function __construct(
        public int $score,
        public RiskLevel $level,
        public array $reasons,
        public bool $underAttack,
        public bool $degraded,
    ) {}
}
