<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Gate;

/** What a refused request is answered with (the `error` field of the JSON body). */
enum GateErrorCode: string
{
    case ChallengeRequired = 'challenge_required';
    case Blocked = 'blocked';
    case RateLimited = 'rate_limited';
    case Unavailable = 'unavailable';

    /** HTTP status: 403 for a challenge, 503 for an unavailable store, 429 otherwise. */
    public function status(): int
    {
        return match ($this) {
            self::ChallengeRequired => 403,
            self::Unavailable => 503,
            self::Blocked, self::RateLimited => 429,
        };
    }
}
