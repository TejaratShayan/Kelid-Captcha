<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use Closure;
use TejaratShayan\Kelid\Store\StoreInterface;

/**
 * Wraps a store and runs a callback "concurrently" with the first `getDel` of a key with the given
 * prefix: before it reaches the inner store (`$before`) or right after (`$before = false`). This
 * simulates a second request that interleaves inside the window of a first one, which PHP cannot
 * otherwise do in a single process.
 */
final class InterleavingStore implements StoreInterface
{
    private bool $armed = true;

    /**
     * @param Closure(): void $interleave
     */
    public function __construct(
        private readonly StoreInterface $inner,
        private readonly Closure $interleave,
        private readonly bool $before = true,
        private readonly string $prefix = 'challenge:',
    ) {}

    public function set(string $key, string $value, int $ttlSeconds, bool $nx = false): bool
    {
        return $this->inner->set($key, $value, $ttlSeconds, $nx);
    }

    public function get(string $key): ?string
    {
        return $this->inner->get($key);
    }

    public function getDel(string $key): ?string
    {
        if ($this->armed && str_starts_with($key, $this->prefix)) {
            $this->armed = false;
            if ($this->before) {
                ($this->interleave)();

                return $this->inner->getDel($key);
            }
            $value = $this->inner->getDel($key);
            ($this->interleave)();

            return $value;
        }

        return $this->inner->getDel($key);
    }

    public function del(string ...$keys): int
    {
        return $this->inner->del(...$keys);
    }

    public function incr(string $key, int $ttlSeconds): int
    {
        return $this->inner->incr($key, $ttlSeconds);
    }

    public function windowHit(string $key, int $nowMs, int $windowMs, int $limit): array
    {
        return $this->inner->windowHit($key, $nowMs, $windowMs, $limit);
    }

    public function windowAdd(string $key, int $nowMs, int $retainMs, int $maxEntries): void
    {
        $this->inner->windowAdd($key, $nowMs, $retainMs, $maxEntries);
    }

    public function windowCount(string $key, int $sinceMs): int
    {
        return $this->inner->windowCount($key, $sinceMs);
    }

    public function distinctAdd(string $key, string $member, int $ttlSeconds, int $cap): int
    {
        return $this->inner->distinctAdd($key, $member, $ttlSeconds, $cap);
    }

    public function distinctCount(string $key): int
    {
        return $this->inner->distinctCount($key);
    }

    public function distinctHas(string $key, string $member): bool
    {
        return $this->inner->distinctHas($key, $member);
    }
}
