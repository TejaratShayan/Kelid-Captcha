<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\RateLimit;

use InvalidArgumentException;

/** At most `limit` events per sliding window of `windowSeconds`. */
final readonly class RateLimitRule
{
    public function __construct(
        public int $limit,
        public int $windowSeconds,
    ) {
        if ($limit < 1 || $windowSeconds < 1) {
            throw new InvalidArgumentException('rate limit rule needs limit >= 1 and windowSeconds >= 1');
        }
    }
}
