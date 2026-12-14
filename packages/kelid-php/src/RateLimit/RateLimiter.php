<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\RateLimit;

use Closure;
use InvalidArgumentException;
use TejaratShayan\Kelid\Store\KeyHash;
use TejaratShayan\Kelid\Store\StoreInterface;
use Throwable;

/**
 * Sliding-window rate limiter on the Kelid store. Keys are hashed before they are stored, so the
 * store holds no raw addresses or identifiers. Store keys (`rl:<rule>:<sha256 prefix>`) match the
 * Node server.
 *
 * ```php
 * $limiter = new RateLimiter($store, ['sms:ip' => new RateLimitRule(5, 3600)]);
 * $result = $limiter->consume('sms:ip', $ip);
 * if (!$result->allowed) { header('Retry-After: ' . $result->retryAfterSeconds); }
 * ```
 */
final class RateLimiter
{
    /** @var Closure(): int */
    private readonly Closure $clock;

    /**
     * @param array<string, RateLimitRule> $rules named rules, e.g. `['challenge:ip' => new RateLimitRule(20, 60)]`
     * @param string $onStoreError what to do when the store fails: `deny` (fail safe) or
     *                                     `allow` (availability over protection). Either way the call does not throw.
     * @param (Closure(): int)|null $clock current time in milliseconds
     * @param (Closure(Throwable): void)|null $onError receives store errors (logging)
     */
    public function __construct(
        private readonly StoreInterface $store,
        private readonly array $rules,
        private readonly string $onStoreError = 'deny',
        ?Closure $clock = null,
        private readonly ?Closure $onError = null,
    ) {
        if ($onStoreError !== 'deny' && $onStoreError !== 'allow') {
            throw new InvalidArgumentException('onStoreError must be "deny" or "allow"');
        }
        $this->clock = $clock ?? static fn(): int => (int) (microtime(true) * 1000);
    }

    /**
     * Counts one event of `$rule` for `$key` (an IP, a device id, an account, ...) unless the
     * window is full. Atomic across processes when the store is shared. Refused events are not
     * counted, so a client that keeps hammering does not extend its own lock-out.
     *
     * @throws InvalidArgumentException for a rule name that was not configured
     */
    public function consume(string $rule, string $key): RateLimitResult
    {
        $definition = $this->rules[$rule] ?? throw new InvalidArgumentException('unknown rate limit rule "' . $rule . '"');
        try {
            $result = $this->store->windowHit(
                'rl:' . $rule . ':' . KeyHash::of($key),
                ($this->clock)(),
                $definition->windowSeconds * 1000,
                $definition->limit,
            );

            return new RateLimitResult(
                $result['allowed'],
                $result['allowed'] ? 0 : max(1, (int) ceil($result['retryAfterMs'] / 1000)),
                max(0, $definition->limit - $result['count']),
                $rule,
            );
        } catch (Throwable $error) {
            if ($this->onError !== null) {
                ($this->onError)($error);
            }
            $allow = $this->onStoreError === 'allow';

            return new RateLimitResult($allow, $allow ? 0 : min(30, $definition->windowSeconds), 0, $rule);
        }
    }

    /**
     * Consumes every pair in order (skipping missing or empty keys) and stops at the first refusal.
     *
     * @param list<array{0: string, 1: string|null}> $pairs rule name and key
     */
    public function consumeAll(array $pairs): RateLimitResult
    {
        $last = new RateLimitResult(true, 0, INF);
        foreach ($pairs as [$rule, $key]) {
            if ($key === null || $key === '') {
                continue;
            }
            $last = $this->consume($rule, $key);
            if (!$last->allowed) {
                return $last;
            }
        }

        return $last;
    }
}
