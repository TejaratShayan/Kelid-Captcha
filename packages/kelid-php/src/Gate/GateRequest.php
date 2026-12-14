<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Gate;

use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\RiskKeys;

/** One attempt at a protected action, as {@see Gate::enforce()} judges it. */
final readonly class GateRequest
{
    /**
     * @param string $action the protected action ("login", "send-sms")
     * @param RiskKeys $keys address, and the account / subject when the action has one
     * @param ClientSignals|null $signals what the browser reported about itself (untrusted hints)
     * @param string|null $userAgent the `User-Agent` header (scoring, and the soft context of a checkbox)
     * @param mixed $solution the solution object the browser sent (the `kelid` payload, decoded
     *                        JSON), or {@see NoSolution::Absent}. Untrusted.
     * @param int|float $cost how many costly actions this attempt represents (an SMS to send = 1);
     *                        a clearance only covers `costlyBudget` of them
     * @param Level|null $minLevel never ask for less than this, whatever the score says (e.g.
     *                             `captcha` before sending an SMS). `checkbox` needs the checkbox
     *                             level enabled on Kelid; without it `captcha` is asked.
     */
    public function __construct(
        public string $action,
        public RiskKeys $keys,
        public ?ClientSignals $signals = null,
        public ?string $userAgent = null,
        public mixed $solution = NoSolution::Absent,
        public int|float $cost = 0,
        public ?Level $minLevel = null,
    ) {}

    public function hasSolution(): bool
    {
        return $this->solution !== NoSolution::Absent;
    }
}
