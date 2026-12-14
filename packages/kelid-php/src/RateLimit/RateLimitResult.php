<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\RateLimit;

/** The outcome of counting one event. */
final readonly class RateLimitResult
{
    /**
     * @param bool $allowed whether the event was counted (false: the window is full)
     * @param int $retryAfterSeconds seconds until one more event is allowed (0 when allowed)
     * @param int|float $remaining events left in the current window (INF when no rule was consulted)
     * @param string|null $rule the rule that was consulted (the one that refused, for `consumeAll`)
     */
    public function __construct(
        public bool $allowed,
        public int $retryAfterSeconds,
        public int|float $remaining,
        public ?string $rule = null,
    ) {}
}
