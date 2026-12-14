<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

/** What {@see Kelid::challenge()} is asked for. */
final readonly class ChallengeRequest
{
    /**
     * @param string            $action          what the challenge is for ("sign-in"); a solution only verifies for the same action (1 to 128 characters)
     * @param string|null       $bindTo          optional binding (device id, session id, IP): a solution only verifies with the same value
     * @param PuzzleType|null   $avoid           the type the user is leaving ("another puzzle"): the next one is of another type
     * @param PuzzleType|null   $type            force a type (tests, demos)
     * @param Level|null        $level           `captcha` (default), `pow` (needs proof of work) or `checkbox` (needs the checkbox option)
     * @param list<string>|null $softContext     checkbox only: soft context parts (network prefix, user agent; an empty part is "unknown"); another value for a known part is answered with `escalate`
     * @param bool              $accessible      request the accessible non-visual challenge (needs `accessible: true`)
     * @param int|null          $powDifficulty   override the proof-of-work difficulty of this challenge (scaled up under attack)
     */
    public function __construct(
        public string $action,
        public ?string $bindTo = null,
        public ?PuzzleType $avoid = null,
        public ?PuzzleType $type = null,
        public ?Level $level = null,
        public ?array $softContext = null,
        public bool $accessible = false,
        public ?int $powDifficulty = null,
    ) {}
}
