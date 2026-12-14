<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Motion;

use TejaratShayan\Kelid\Exception\ConfigException;

/**
 * The tunable limits of the trace check (the defaults are the reference `TRACE_LIMITS`).
 * Every field may be overridden with {@see withOverrides()}.
 */
final readonly class TraceLimits
{
    /**
     * @param int|float $minDragSamples        fewest samples of a drag
     * @param int|float $minKeySamples         fewest samples of a key trace
     * @param int|float $minDragDurationMs     shortest drag (also the shortest key trace)
     * @param int|float $maxDurationMs         longest trace
     * @param int|float $maxZeroDtRatio        share of samples with the same timestamp as the previous one
     * @param int|float $maxSpeed              pixels per millisecond (image pixels): ~10 000 px/s is beyond any hand
     * @param int|float $maxZeroDtJump         largest jump (pixels) between two samples of the same timestamp
     * @param int|float $minSpeedVariation     coefficient of variation of the segment speeds below which the motion is "constant"
     * @param int|float $minLateralDeviation   largest distance (pixels) of the path from the straight chord below which it is a ruler line
     * @param int|float $minPathLength         shortest path (pixels)
     * @param int|float $minTapGapMs           shortest gap between two taps
     * @param int|float $minTapSpanMs          shortest span of a tap sequence
     * @param int|float $tapMatchDistance      how far (pixels) a tap sample may be from the claimed tap
     * @param int|float $minLinkTapGapMs       two taps of a link puzzle: a person needs a moment
     * @param int|float $linkEndDistance       a link drag may start and end this far (pixels) from the claimed points
     * @param int|float $linkTapSlop           below this distance (pixels) a pointer gesture is a tap, not a drag (client rule)
     * @param int|float $minCheckboxSamples    checkbox: fewest samples of the approach
     * @param int|float $minCheckboxDurationMs checkbox: shortest approach
     * @param int|float $checkboxEndDistance   checkbox: the approach must end this close (pixels) to where the box was clicked
     */
    public function __construct(
        public int|float $minDragSamples = 8,
        public int|float $minKeySamples = 3,
        public int|float $minDragDurationMs = 300,
        public int|float $maxDurationMs = 180_000,
        public int|float $maxZeroDtRatio = 0.3,
        public int|float $maxSpeed = 10,
        public int|float $maxZeroDtJump = 25,
        public int|float $minSpeedVariation = 0.08,
        public int|float $minLateralDeviation = 0.6,
        public int|float $minPathLength = 15,
        public int|float $minTapGapMs = 120,
        public int|float $minTapSpanMs = 700,
        public int|float $tapMatchDistance = 3,
        public int|float $minLinkTapGapMs = 250,
        public int|float $linkEndDistance = 3,
        public int|float $linkTapSlop = 12,
        public int|float $minCheckboxSamples = 8,
        public int|float $minCheckboxDurationMs = 150,
        public int|float $checkboxEndDistance = 6,
    ) {}

    /** The names of the limits, in declaration order. */
    private const FIELDS = [
        'minDragSamples', 'minKeySamples', 'minDragDurationMs', 'maxDurationMs', 'maxZeroDtRatio',
        'maxSpeed', 'maxZeroDtJump', 'minSpeedVariation', 'minLateralDeviation', 'minPathLength',
        'minTapGapMs', 'minTapSpanMs', 'tapMatchDistance', 'minLinkTapGapMs', 'linkEndDistance',
        'linkTapSlop', 'minCheckboxSamples', 'minCheckboxDurationMs', 'checkboxEndDistance',
    ];

    /**
     * A copy with some limits replaced. Unknown names and values that are not finite numbers are
     * refused (a typo in a configuration must not silently keep the default).
     *
     * @param array<string, mixed> $overrides
     *
     * @throws ConfigException
     */
    public function withOverrides(array $overrides): self
    {
        $values = [];
        foreach (self::FIELDS as $field) {
            $values[$field] = $this->{$field};
        }
        foreach ($overrides as $name => $value) {
            if (!in_array($name, self::FIELDS, true)) {
                throw new ConfigException(sprintf('Unknown trace limit "%s".', (string) $name));
            }
            if (!(is_int($value) || is_float($value)) || (is_float($value) && !is_finite($value))) {
                throw new ConfigException(sprintf('Trace limit "%s" must be a finite number.', $name));
            }
            $values[$name] = $value;
        }

        return new self(...$values);
    }
}
