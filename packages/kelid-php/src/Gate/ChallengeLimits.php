<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Gate;

use TejaratShayan\Kelid\RateLimit\RateLimitRule;

/**
 * Limits on issuing challenges (puzzle harvesting protection). A rule left out keeps its default:
 * 20 per minute per address, 100 per minute per /24 (or /48) and 20 per minute per device.
 */
final readonly class ChallengeLimits
{
    public RateLimitRule $perIp;
    public RateLimitRule $perIpPrefix;
    public RateLimitRule $perDevice;

    public function __construct(?RateLimitRule $perIp = null, ?RateLimitRule $perIpPrefix = null, ?RateLimitRule $perDevice = null)
    {
        $this->perIp = $perIp ?? new RateLimitRule(20, 60);
        $this->perIpPrefix = $perIpPrefix ?? new RateLimitRule(100, 60);
        $this->perDevice = $perDevice ?? new RateLimitRule(20, 60);
    }
}
