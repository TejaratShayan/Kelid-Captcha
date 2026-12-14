<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/** An opt-in non-visual text challenge: what to read out and the (normalised) expected answer. */
final readonly class AccessibleChallenge
{
    /**
     * @param string $expected already normalised with {@see Accessible::normalize()}
     */
    public function __construct(
        public string $prompt,
        public string $expected,
    ) {}
}
