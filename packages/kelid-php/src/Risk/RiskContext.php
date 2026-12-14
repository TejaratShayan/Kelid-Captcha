<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/** What the request tells about the client: its signals and User-Agent header. */
final readonly class RiskContext
{
    public function __construct(
        public ?ClientSignals $signals = null,
        public ?string $userAgent = null,
    ) {}
}
