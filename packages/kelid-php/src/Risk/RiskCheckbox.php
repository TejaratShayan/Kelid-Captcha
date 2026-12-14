<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/**
 * The optional checkbox level: a score from `threshold` up to the `captcha` threshold asks for the
 * checkbox instead of the invisible proof of work. Must lie between `thresholds.pow` and
 * `thresholds.captcha` (checked by the gate). A keyboard or touch checkbox pass while the score is
 * `assistedMargin` or more above `threshold` is not accepted: a puzzle follows.
 */
final readonly class RiskCheckbox
{
    public function __construct(
        public int|float $threshold,
        public int|float $assistedMargin,
    ) {}
}
