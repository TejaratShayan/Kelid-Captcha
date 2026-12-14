<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Motion;

use TejaratShayan\Kelid\Puzzle\Point;

/**
 * What the trace check looks at: the interaction trace plus the claimed answer it must lead to.
 * Fields a caller leaves out (null) skip the comparison they feed.
 */
final readonly class TraceInput
{
    /**
     * @param string                                              $type      a puzzle type value, or `checkbox` (the approach of the pointer to the "I'm not a robot" box)
     * @param string                                              $input     `pointer`, `keyboard` or `touch`
     * @param list<TraceSample>|null                              $trace     null when the client sent none
     * @param float|null                                          $x         slider: the claimed piece position (top-left of the sprite)
     * @param float|null                                          $y         slider: the claimed piece position (top-left of the sprite)
     * @param array{size: float|int, startX: float|int, startY: float|int}|null $piece slider: side of the piece sprite and where it started (the tray), image pixels
     * @param list<Point>|null                                    $taps      icons, odd, swap, pair, shadow, ...: the claimed taps (the link types send exactly two: from, to)
     * @param float|null                                          $angle     rotate, ring: the claimed angle (their key traces end on it, in `x`)
     * @param float|null                                          $scale     scale: the claimed multiplier (its key trace ends on it times 100, in `x`)
     * @param array{x: float|int, y: float|int}|null              $click     checkbox: where the box was activated
     * @param float|int|null                                      $elapsedMs checkbox: how long the box was on screen before that
     */
    public function __construct(
        public string $type,
        public string $input,
        public ?array $trace,
        public ?float $x = null,
        public ?float $y = null,
        public ?array $piece = null,
        public ?array $taps = null,
        public ?float $angle = null,
        public ?float $scale = null,
        public ?array $click = null,
        public int|float|null $elapsedMs = null,
    ) {}
}
