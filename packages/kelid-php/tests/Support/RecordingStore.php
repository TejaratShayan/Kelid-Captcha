<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use Closure;
use TejaratShayan\Kelid\Exception\StoreException;
use TejaratShayan\Kelid\Store\MemoryStore;
use TejaratShayan\Kelid\Store\StoreInterface;

/**
 * A MemoryStore that logs every call (method and arguments) and can be switched "down" (every
 * call throws and is not logged), mirroring the wrapper of tools/vectors-risk.mjs.
 */
final class RecordingStore implements StoreInterface
{
    public bool $down = false;

    /** @var list<list<mixed>> */
    public array $calls = [];

    private readonly MemoryStore $inner;

    /**
     * @param Closure(): int $clock
     */
    public function __construct(Closure $clock)
    {
        $this->inner = new MemoryStore($clock);
    }

    /**
     * Returns and clears the log.
     *
     * @return list<list<mixed>>
     */
    public function takeCalls(): array
    {
        $calls = $this->calls;
        $this->calls = [];

        return $calls;
    }

    public function set(string $key, string $value, int $ttlSeconds, bool $nx = false): bool
    {
        $this->enter('set', $key, $value, $ttlSeconds);

        return $this->inner->set($key, $value, $ttlSeconds, $nx);
    }

    public function get(string $key): ?string
    {
        $this->enter('get', $key);

        return $this->inner->get($key);
    }

    public function getDel(string $key): ?string
    {
        $this->enter('getDel', $key);

        return $this->inner->getDel($key);
    }

    public function del(string ...$keys): int
    {
        $this->enter('del', ...$keys);

        return $this->inner->del(...$keys);
    }

    public function incr(string $key, int $ttlSeconds): int
    {
        $this->enter('incr', $key, $ttlSeconds);

        return $this->inner->incr($key, $ttlSeconds);
    }

    public function windowHit(string $key, int $nowMs, int $windowMs, int $limit): array
    {
        $this->enter('windowHit', $key, $nowMs, $windowMs, $limit);

        return $this->inner->windowHit($key, $nowMs, $windowMs, $limit);
    }

    public function windowAdd(string $key, int $nowMs, int $retainMs, int $maxEntries): void
    {
        $this->enter('windowAdd', $key, $nowMs, $retainMs, $maxEntries);
        $this->inner->windowAdd($key, $nowMs, $retainMs, $maxEntries);
    }

    public function windowCount(string $key, int $sinceMs): int
    {
        $this->enter('windowCount', $key, $sinceMs);

        return $this->inner->windowCount($key, $sinceMs);
    }

    public function distinctAdd(string $key, string $member, int $ttlSeconds, int $cap): int
    {
        $this->enter('distinctAdd', $key, $member, $ttlSeconds, $cap);

        return $this->inner->distinctAdd($key, $member, $ttlSeconds, $cap);
    }

    public function distinctCount(string $key): int
    {
        $this->enter('distinctCount', $key);

        return $this->inner->distinctCount($key);
    }

    public function distinctHas(string $key, string $member): bool
    {
        $this->enter('distinctHas', $key, $member);

        return $this->inner->distinctHas($key, $member);
    }

    private function enter(string $method, string|int ...$args): void
    {
        if ($this->down) {
            throw new StoreException('store down');
        }
        $this->calls[] = array_values([$method, ...$args]);
    }
}
