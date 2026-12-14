<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store;

/**
 * Where Kelid keeps server-side state: pending challenges (the answer never leaves the server),
 * rate-limit windows, risk counters and clearances. Every method must be atomic on its own and
 * may throw {@see \TejaratShayan\Kelid\Exception\StoreException} when the backend is unavailable.
 *
 * Keys are plain strings namespaced by the caller (`challenge:...`); values are strings.
 */
interface StoreInterface
{
    /**
     * Stores `$value` for `$ttlSeconds`. With `$nx` only when the key is absent. Returns whether it
     * was stored.
     */
    public function set(string $key, string $value, int $ttlSeconds, bool $nx = false): bool;

    public function get(string $key): ?string;

    /**
     * Atomic read-and-delete. This is what makes a challenge single use: of any number of
     * concurrent callers exactly one receives the value.
     */
    public function getDel(string $key): ?string;

    /** Deletes keys; returns how many existed. */
    public function del(string ...$keys): int;

    /**
     * Atomic counter: increments (creating it at 1) and, when it is created, expires it after
     * `$ttlSeconds`. Returns the new value.
     */
    public function incr(string $key, int $ttlSeconds): int;

    /**
     * Sliding-window log. Adds an event at `$nowMs` unless the window already holds `$limit` events
     * (events older than `$windowMs` are dropped first). Atomic: concurrent callers can never
     * exceed `$limit`. `retryAfterMs` is how long until the oldest event leaves the window.
     *
     * @return array{allowed: bool, count: int, retryAfterMs: int}
     */
    public function windowHit(string $key, int $nowMs, int $windowMs, int $limit): array;

    /** Records an event unconditionally, keeps at most `$maxEntries` and `$retainMs` of history. */
    public function windowAdd(string $key, int $nowMs, int $retainMs, int $maxEntries): void;

    /** Events recorded at or after `$sinceMs`. */
    public function windowCount(string $key, int $sinceMs): int;

    /**
     * Adds `$member` to a bounded set that expires `$ttlSeconds` after the last add; returns the
     * number of distinct members (the set stops growing at `$cap`).
     */
    public function distinctAdd(string $key, string $member, int $ttlSeconds, int $cap): int;

    public function distinctCount(string $key): int;

    public function distinctHas(string $key, string $member): bool;
}
