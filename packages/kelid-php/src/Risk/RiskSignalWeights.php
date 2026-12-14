<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/** Fixed additions (points) for client signals. */
final readonly class RiskSignalWeights
{
    /**
     * @param int|float $untrusted synthetic JS-dispatched events (`event.isTrusted === false`)
     * @param int|float $tampered stealth / headless browser environment integrity anomalies
     * @param int|float $noDevice the account has known devices but this request names none
     */
    public function __construct(
        public int|float $newDevice,
        public int|float $fastFill,
        public int|float $webdriver,
        public int|float $untrusted,
        public int|float $tampered,
        public int|float $missingJs,
        public int|float $automationUserAgent,
        public int|float $noDevice,
    ) {}
}
