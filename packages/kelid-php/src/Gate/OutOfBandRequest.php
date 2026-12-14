<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Gate;

use TejaratShayan\Kelid\Risk\ClientSignals;

/** What {@see Gate::passOutOfBand()} needs: the account is required (the limits count on it). */
final readonly class OutOfBandRequest
{
    public function __construct(
        public string $action,
        public string $ip,
        public string $account,
        public ?ClientSignals $signals = null,
    ) {}
}
