<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

/** The outcome of {@see Kelid::verify()}: a proof, or the reason of the refusal. */
final readonly class Verdict
{
    private function __construct(
        public bool $ok,
        public ?KelidProof $proof,
        public ?FailureReason $reason,
    ) {}

    public static function accepted(KelidProof $proof): self
    {
        return new self(true, $proof, null);
    }

    public static function refused(FailureReason $reason): self
    {
        return new self(false, null, $reason);
    }
}
