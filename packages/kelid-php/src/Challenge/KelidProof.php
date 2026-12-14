<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

/**
 * Evidence that a challenge was just verified. {@see Kelid::verify()} is the only producer, and a
 * clearance can only be granted with one, so a clearance can never be minted without a verified
 * answer. The constructor is public only so that tests can build one; application code must not.
 *
 * @internal
 */
final readonly class KelidProof
{
    public function __construct(
        public string $action,
        public Level $level,
        public ?PuzzleType $type,
        public ?string $bindTo,
        /** Verification time in epoch milliseconds. */
        public int $verifiedAt,
        /** True when verified through the opt-in accessible challenge (does not grant clearance). */
        public bool $accessible = false,
        /** Checkbox proofs: how the box was operated (`pointer`, `keyboard`, `touch`). */
        public ?string $input = null,
    ) {}
}
