<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Gate;

use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;

/** What {@see Gate::challenge()} is asked for (rate limited per address, network prefix and device). */
final readonly class GateChallengeRequest
{
    /**
     * @param PuzzleType|null $avoid the type the user is leaving ("another puzzle")
     * @param Level|null $level default `captcha`
     * @param bool $accessible request the accessible non-visual challenge (when enabled on Kelid)
     * @param string|null $userAgent the client's user agent. Pass it for `checkbox` challenges: a
     *                               solution that arrives with another one (or from another
     *                               network prefix) is answered with a puzzle, not a pass.
     */
    public function __construct(
        public string $action,
        public string $ip,
        public ?string $deviceId = null,
        public ?PuzzleType $avoid = null,
        public ?Level $level = null,
        public bool $accessible = false,
        public ?string $userAgent = null,
    ) {}
}
