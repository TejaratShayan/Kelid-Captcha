<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/** The per-counter factors of the risk score. Property names are the factor (reason) names. */
final readonly class RiskFactors
{
    /** Names in evaluation order (this is also the order of the `reasons` of an assessment). */
    public const NAMES = [
        'accountFailures15m',
        'accountFailures24h',
        'ipFailures15m',
        'ipFailures24h',
        'ipPrefixFailures15m',
        'deviceFailures15m',
        'ipVelocity1m',
        'distinctSubjectsPerIp',
        'distinctSubjectsPerDevice',
    ];

    /**
     * @param RiskFactor $accountFailures15m failed attempts per entity and sliding window (units = failures in the window)
     * @param RiskFactor $ipVelocity1m requests of this action per IP in the last minute
     * @param RiskFactor $distinctSubjectsPerIp distinct subjects beyond the first tried from one IP in 24 h
     * @param RiskFactor $distinctSubjectsPerDevice distinct subjects beyond the first tried from one device in 24 h
     */
    public function __construct(
        public RiskFactor $accountFailures15m,
        public RiskFactor $accountFailures24h,
        public RiskFactor $ipFailures15m,
        public RiskFactor $ipFailures24h,
        public RiskFactor $ipPrefixFailures15m,
        public RiskFactor $deviceFailures15m,
        public RiskFactor $ipVelocity1m,
        public RiskFactor $distinctSubjectsPerIp,
        public RiskFactor $distinctSubjectsPerDevice,
    ) {}

    /**
     * @return array<string, RiskFactor> factor name => factor, in evaluation order
     */
    public function all(): array
    {
        return [
            'accountFailures15m' => $this->accountFailures15m,
            'accountFailures24h' => $this->accountFailures24h,
            'ipFailures15m' => $this->ipFailures15m,
            'ipFailures24h' => $this->ipFailures24h,
            'ipPrefixFailures15m' => $this->ipPrefixFailures15m,
            'deviceFailures15m' => $this->deviceFailures15m,
            'ipVelocity1m' => $this->ipVelocity1m,
            'distinctSubjectsPerIp' => $this->distinctSubjectsPerIp,
            'distinctSubjectsPerDevice' => $this->distinctSubjectsPerDevice,
        ];
    }
}
