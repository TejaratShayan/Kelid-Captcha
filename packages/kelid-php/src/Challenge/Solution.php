<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

use TejaratShayan\Kelid\Motion\TraceSample;
use TejaratShayan\Kelid\Puzzle\Point;

/**
 * The answer to a challenge as the browser sends it, already validated by {@see SolutionParser}
 * (every number finite and inside its documented bounds, every list inside its documented length).
 *
 * `type` is a puzzle type value or `checkbox`; `input` is `pointer`, `keyboard` or `touch`.
 */
final readonly class Solution
{
    /**
     * @param list<Point>|null       $taps  tap order (icons) or the two points (swap, pair, shadow, ...)
     * @param list<TraceSample>|null $trace the interaction the answer came from
     * @param array{x: float, y: float}|null $click checkbox: where the box was activated, relative to its top-left corner
     * @param array{width: float, height: float}|null $box checkbox: the size of the box on screen
     */
    public function __construct(
        public string $id,
        public int $powNumber = 0,
        public ?string $type = null,
        public ?float $x = null,
        public ?float $y = null,
        public ?float $angle = null,
        public ?float $scale = null,
        public ?array $taps = null,
        public ?string $text = null,
        public ?string $input = null,
        public ?array $trace = null,
        public ?array $click = null,
        public ?array $box = null,
        public ?float $elapsedMs = null,
    ) {}
}
