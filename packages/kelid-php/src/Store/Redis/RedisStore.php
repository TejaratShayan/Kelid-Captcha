<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Redis;

use TejaratShayan\Kelid\Exception\StoreException;
use TejaratShayan\Kelid\Store\StoreInterface;
use Throwable;

/**
 * Store on Redis or Valkey, safe to share between any number of PHP workers and hosts. Single use
 * of a challenge is `GETDEL` (Redis 6.2+; older servers fall back to a Lua script automatically),
 * counters and windows are Lua scripts, so each operation is atomic on the server. Every
 * operation touches exactly one key, so it works on Redis Cluster.
 *
 * The client is reached through {@see RedisClientInterface} (ext-redis: {@see PhpRedisClient},
 * Predis: {@see PredisClient}); this class never references either library. Always configure
 * connect and read timeouts on the client so an unavailable Redis fails fast instead of hanging
 * the request; any failure surfaces as {@see StoreException} (no credentials in the message).
 */
final class RedisStore implements StoreInterface
{
    private const INCR = <<<'LUA'
        local value = redis.call('INCR', KEYS[1])
        if value == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
        return value
        LUA;

    private const GETDEL = <<<'LUA'
        local value = redis.call('GET', KEYS[1])
        if value then redis.call('DEL', KEYS[1]) end
        return value
        LUA;

    private const WINDOW_HIT = <<<'LUA'
        local now = tonumber(ARGV[1])
        local window = tonumber(ARGV[2])
        local limit = tonumber(ARGV[3])
        redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
        local count = redis.call('ZCARD', KEYS[1])
        if count >= limit then
          local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
          local retry = window
          if oldest[2] then retry = tonumber(oldest[2]) + window - now end
          if retry < 1 then retry = 1 end
          return {0, count, retry}
        end
        redis.call('ZADD', KEYS[1], now, ARGV[4])
        redis.call('PEXPIRE', KEYS[1], window)
        return {1, count + 1, 0}
        LUA;

    private const WINDOW_ADD = <<<'LUA'
        local now = tonumber(ARGV[1])
        local retain = tonumber(ARGV[2])
        local max = tonumber(ARGV[3])
        redis.call('ZADD', KEYS[1], now, ARGV[4])
        redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - retain)
        redis.call('ZREMRANGEBYRANK', KEYS[1], 0, -(max + 1))
        redis.call('PEXPIRE', KEYS[1], retain)
        return 1
        LUA;

    private const DISTINCT_ADD = <<<'LUA'
        local cap = tonumber(ARGV[3])
        if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 or redis.call('SCARD', KEYS[1]) < cap then
          redis.call('SADD', KEYS[1], ARGV[1])
        end
        redis.call('EXPIRE', KEYS[1], ARGV[2])
        return redis.call('SCARD', KEYS[1])
        LUA;

    private bool $getDelSupported = true;

    private int $sequence = 0;

    /**
     * @param string $prefix prepended to every key (a separate namespace per application)
     */
    public function __construct(
        private readonly RedisClientInterface $client,
        private readonly string $prefix = 'kelid:',
    ) {}

    public function set(string $key, string $value, int $ttlSeconds, bool $nx = false): bool
    {
        $args = [$this->k($key), $value, 'EX', (string) max(1, $ttlSeconds)];
        if ($nx) {
            $args[] = 'NX';
        }

        return $this->run('SET', ...$args) === 'OK';
    }

    public function get(string $key): ?string
    {
        return $this->text($this->run('GET', $this->k($key)));
    }

    public function getDel(string $key): ?string
    {
        if ($this->getDelSupported) {
            try {
                return $this->text($this->run('GETDEL', $this->k($key)));
            } catch (StoreException $e) {
                // Redis < 6.2: remember and fall back to the equivalent Lua script.
                if (!$this->isUnknownCommand($e)) {
                    throw $e;
                }
                $this->getDelSupported = false;
            }
        }

        return $this->text($this->script(self::GETDEL, $key));
    }

    public function del(string ...$keys): int
    {
        $removed = 0;
        // One key per command keeps cluster mode working.
        foreach ($keys as $key) {
            $removed += $this->number($this->run('DEL', $this->k($key)));
        }

        return $removed;
    }

    public function incr(string $key, int $ttlSeconds): int
    {
        return $this->number($this->script(self::INCR, $key, [(string) max(1, $ttlSeconds)]));
    }

    public function windowHit(string $key, int $nowMs, int $windowMs, int $limit): array
    {
        $result = $this->script(self::WINDOW_HIT, $key, [
            (string) $nowMs,
            (string) $windowMs,
            (string) $limit,
            $this->member($nowMs),
        ]);
        if (!\is_array($result)) {
            throw new StoreException('Redis returned an unexpected reply to the window script.');
        }

        return [
            'allowed' => $this->number($result[0] ?? 0) === 1,
            'count' => $this->number($result[1] ?? 0),
            'retryAfterMs' => $this->number($result[2] ?? 0),
        ];
    }

    public function windowAdd(string $key, int $nowMs, int $retainMs, int $maxEntries): void
    {
        $this->script(self::WINDOW_ADD, $key, [
            (string) $nowMs,
            (string) $retainMs,
            (string) max(1, $maxEntries),
            $this->member($nowMs),
        ]);
    }

    public function windowCount(string $key, int $sinceMs): int
    {
        return $this->number($this->run('ZCOUNT', $this->k($key), (string) $sinceMs, '+inf'));
    }

    public function distinctAdd(string $key, string $member, int $ttlSeconds, int $cap): int
    {
        return $this->number($this->script(self::DISTINCT_ADD, $key, [
            $member,
            (string) max(1, $ttlSeconds),
            (string) $cap,
        ]));
    }

    public function distinctCount(string $key): int
    {
        return $this->number($this->run('SCARD', $this->k($key)));
    }

    public function distinctHas(string $key, string $member): bool
    {
        return $this->number($this->run('SISMEMBER', $this->k($key), $member)) === 1;
    }

    private function k(string $key): string
    {
        return $this->prefix . $key;
    }

    /** Unique sorted-set member: two events in the same millisecond must not collapse into one. */
    private function member(int $nowMs): string
    {
        $this->sequence = ($this->sequence + 1) % 1_000_000;

        return $nowMs . '-' . $this->sequence . '-' . bin2hex(random_bytes(6));
    }

    private function text(mixed $value): ?string
    {
        return $value === null || $value === false ? null : (string) (\is_scalar($value) ? $value : '');
    }

    private function number(mixed $value): int
    {
        return \is_int($value) ? $value : (int) (\is_scalar($value) ? $value : 0);
    }

    private function isUnknownCommand(StoreException $e): bool
    {
        return preg_match('/unknown command|ERR unknown/i', $e->getMessage()) === 1;
    }

    /**
     * @param list<string> $args
     */
    private function script(string $script, string $key, array $args = []): mixed
    {
        try {
            return $this->client->eval($script, $this->k($key), $args);
        } catch (Throwable $e) {
            throw $this->wrap('EVAL', $e);
        }
    }

    private function run(string $command, string ...$args): mixed
    {
        try {
            return $this->client->call($command, ...$args);
        } catch (Throwable $e) {
            throw $this->wrap($command, $e);
        }
    }

    /**
     * The wrapped message keeps the server error text only for "unknown command" (needed for the
     * GETDEL fallback); connection details and anything else a driver may print are dropped, and
     * the original exception is not attached, so credentials never reach logs through it.
     */
    private function wrap(string $command, Throwable $e): StoreException
    {
        $detail = preg_match('/unknown command/i', $e->getMessage()) === 1 ? ' (unknown command)' : '';

        return new StoreException(\sprintf('Redis command %s failed: %s%s', $command, $e::class, $detail));
    }
}
