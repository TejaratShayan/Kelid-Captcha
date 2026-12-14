<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store;

use Closure;
use InvalidArgumentException;

/**
 * In-memory store for tests, the CLI and single long-running workers (Swoole, RoadRunner,
 * FrankenPHP worker mode, ReactPHP).
 *
 * PHP-FPM and mod_php do NOT share memory between requests or workers: with them every request
 * would see an empty store, so challenges could never be verified. Use {@see Redis\RedisStore} or
 * {@see Pdo\PdoStore} there. Inside one process every method runs to completion without yielding,
 * so each operation is atomic; do not share an instance between threads.
 *
 * Expiry is lazy (an expired key is dropped when it is touched) plus a periodic sweep every
 * {@see self::SWEEP_EVERY} writes, and the number of keys is bounded by `$maxKeys` (the oldest
 * inserted keys are evicted first).
 */
final class MemoryStore implements StoreInterface
{
    private const SWEEP_EVERY = 256;

    private const VALUE = 0;
    private const WINDOW = 1;
    private const SET = 2;

    /**
     * @var array<string, array{kind: int, value: string|list<int>|array<string, true>, expiresAt: int}>
     */
    private array $entries = [];

    private int $operations = 0;

    /** @var Closure(): int */
    private readonly Closure $clock;

    /**
     * @param (Closure(): int)|null $clock current time in milliseconds (tests); defaults to the wall clock
     * @param int $maxKeys most keys held at once; the oldest inserted are evicted beyond it
     */
    public function __construct(?Closure $clock = null, private readonly int $maxKeys = 100_000)
    {
        if ($maxKeys < 1) {
            throw new InvalidArgumentException('maxKeys must be at least 1.');
        }
        $this->clock = $clock ?? static fn(): int => (int) floor(microtime(true) * 1000);
    }

    /** Number of keys currently held (expired ones not yet swept included). */
    public function size(): int
    {
        return \count($this->entries);
    }

    public function set(string $key, string $value, int $ttlSeconds, bool $nx = false): bool
    {
        $this->housekeeping();
        if ($nx && $this->live($key) !== null) {
            return false;
        }
        $this->put($key, self::VALUE, $value, $this->now() + $ttlSeconds * 1000);

        return true;
    }

    public function get(string $key): ?string
    {
        $entry = $this->live($key);

        return $entry !== null && $entry['kind'] === self::VALUE && \is_string($entry['value']) ? $entry['value'] : null;
    }

    public function getDel(string $key): ?string
    {
        $entry = $this->live($key);
        unset($this->entries[$key]);

        return $entry !== null && $entry['kind'] === self::VALUE && \is_string($entry['value']) ? $entry['value'] : null;
    }

    public function del(string ...$keys): int
    {
        $removed = 0;
        foreach ($keys as $key) {
            if ($this->live($key) !== null) {
                ++$removed;
            }
            unset($this->entries[$key]);
        }

        return $removed;
    }

    public function incr(string $key, int $ttlSeconds): int
    {
        $this->housekeeping();
        $entry = $this->live($key);
        if ($entry !== null && $entry['kind'] === self::VALUE && is_numeric($entry['value'])) {
            $next = (int) $entry['value'] + 1;
            $this->entries[$key]['value'] = (string) $next;

            return $next;
        }
        $this->put($key, self::VALUE, '1', $this->now() + $ttlSeconds * 1000);

        return 1;
    }

    public function windowHit(string $key, int $nowMs, int $windowMs, int $limit): array
    {
        $this->housekeeping();
        $events = $this->events($key);
        $events = array_values(array_filter($events, static fn(int $at): bool => $at > $nowMs - $windowMs));
        if (\count($events) >= $limit) {
            $oldest = $events[0] ?? $nowMs;

            return [
                'allowed' => false,
                'count' => \count($events),
                'retryAfterMs' => max(1, $oldest + $windowMs - $nowMs),
            ];
        }
        $events[] = $nowMs;
        // Kept ascending so the first element is always the oldest (same as the Redis sorted set).
        sort($events);
        $this->put($key, self::WINDOW, $events, $nowMs + $windowMs);

        return ['allowed' => true, 'count' => \count($events), 'retryAfterMs' => 0];
    }

    public function windowAdd(string $key, int $nowMs, int $retainMs, int $maxEntries): void
    {
        $this->housekeeping();
        $events = $this->events($key);
        $events[] = $nowMs;
        sort($events);
        $events = array_values(array_filter($events, static fn(int $at): bool => $at > $nowMs - $retainMs));
        $this->put($key, self::WINDOW, \array_slice($events, -max(1, $maxEntries)), $nowMs + $retainMs);
    }

    public function windowCount(string $key, int $sinceMs): int
    {
        $entry = $this->live($key);
        if ($entry === null || $entry['kind'] !== self::WINDOW || !\is_array($entry['value'])) {
            return 0;
        }

        return \count(array_filter($entry['value'], static fn(mixed $at): bool => \is_int($at) && $at >= $sinceMs));
    }

    public function distinctAdd(string $key, string $member, int $ttlSeconds, int $cap): int
    {
        $this->housekeeping();
        $members = $this->members($key);
        if (isset($members[$member]) || \count($members) < $cap) {
            $members[$member] = true;
        }
        $this->put($key, self::SET, $members, $this->now() + $ttlSeconds * 1000);

        return \count($members);
    }

    public function distinctCount(string $key): int
    {
        return \count($this->members($key));
    }

    public function distinctHas(string $key, string $member): bool
    {
        return isset($this->members($key)[$member]);
    }

    /** Drops every expired key now; returns how many were removed. */
    public function purgeExpired(): int
    {
        $now = $this->now();
        $removed = 0;
        foreach ($this->entries as $key => $entry) {
            if ($entry['expiresAt'] <= $now) {
                unset($this->entries[$key]);
                ++$removed;
            }
        }

        return $removed;
    }

    private function now(): int
    {
        return ($this->clock)();
    }

    /**
     * @param string|list<int>|array<string, true> $value
     */
    private function put(string $key, int $kind, string|array $value, int $expiresAt): void
    {
        // Re-inserting moves the key to the end so eviction order follows the last write.
        unset($this->entries[$key]);
        $this->entries[$key] = ['kind' => $kind, 'value' => $value, 'expiresAt' => $expiresAt];
    }

    /**
     * @return array{kind: int, value: string|list<int>|array<string, true>, expiresAt: int}|null
     */
    private function live(string $key): ?array
    {
        $entry = $this->entries[$key] ?? null;
        if ($entry === null) {
            return null;
        }
        if ($entry['expiresAt'] <= $this->now()) {
            unset($this->entries[$key]);

            return null;
        }

        return $entry;
    }

    /** @return list<int> */
    private function events(string $key): array
    {
        $entry = $this->live($key);
        if ($entry === null || $entry['kind'] !== self::WINDOW || !\is_array($entry['value'])) {
            return [];
        }

        return array_values(array_filter($entry['value'], '\is_int'));
    }

    /** @return array<string, true> */
    private function members(string $key): array
    {
        $entry = $this->live($key);
        if ($entry === null || $entry['kind'] !== self::SET || !\is_array($entry['value'])) {
            return [];
        }

        /** @var array<string, true> $members */
        $members = $entry['value'];

        return $members;
    }

    /** Occasional sweep so abandoned keys do not pile up, plus the hard cap. */
    private function housekeeping(): void
    {
        ++$this->operations;
        if ($this->operations % self::SWEEP_EVERY !== 0 && \count($this->entries) <= $this->maxKeys) {
            return;
        }
        $this->purgeExpired();
        while (\count($this->entries) > $this->maxKeys) {
            $oldest = array_key_first($this->entries);
            if ($oldest === null) {
                break;
            }
            unset($this->entries[$oldest]);
        }
    }
}
