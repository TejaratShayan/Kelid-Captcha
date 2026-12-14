<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

use InvalidArgumentException;

/** Counters read from the store for one assessment (plain numbers: scoring is a pure function). */
final readonly class RiskSnapshot
{
    /**
     * @param int|float $clusterFailures failures across the deployment in the attack window
     * @param bool $accountHasDevices the account has at least one remembered device
     * @param bool $deviceKnown this request's device is among the account's remembered devices
     */
    public function __construct(
        public int|float $accountFailures15m = 0,
        public int|float $accountFailures24h = 0,
        public int|float $ipFailures15m = 0,
        public int|float $ipFailures24h = 0,
        public int|float $ipPrefixFailures15m = 0,
        public int|float $deviceFailures15m = 0,
        public int|float $ipVelocity1m = 0,
        public int|float $distinctSubjectsPerIp = 0,
        public int|float $distinctSubjectsPerDevice = 0,
        public int|float $clusterFailures = 0,
        public bool $accountHasDevices = false,
        public bool $deviceKnown = false,
    ) {}

    /**
     * The counter behind a factor name (see {@see RiskFactors::NAMES}).
     */
    public function counter(string $factor): int|float
    {
        return match ($factor) {
            'accountFailures15m' => $this->accountFailures15m,
            'accountFailures24h' => $this->accountFailures24h,
            'ipFailures15m' => $this->ipFailures15m,
            'ipFailures24h' => $this->ipFailures24h,
            'ipPrefixFailures15m' => $this->ipPrefixFailures15m,
            'deviceFailures15m' => $this->deviceFailures15m,
            'ipVelocity1m' => $this->ipVelocity1m,
            'distinctSubjectsPerIp' => $this->distinctSubjectsPerIp,
            'distinctSubjectsPerDevice' => $this->distinctSubjectsPerDevice,
            default => throw new InvalidArgumentException("unknown risk factor {$factor}"),
        };
    }

    /** No counters at all (a fresh deployment, or the store being down). */
    public static function empty(): self
    {
        return new self();
    }
}
