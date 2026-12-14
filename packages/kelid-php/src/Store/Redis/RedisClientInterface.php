<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Redis;

/**
 * The tiny part of a Redis client that {@see RedisStore} needs: raw commands and `EVAL`. Adapters
 * exist for ext-redis ({@see PhpRedisClient}) and Predis ({@see PredisClient}); implement this
 * interface to use another driver.
 *
 * Contract for every adapter:
 *  - a nil reply is returned as `null` (never `false`),
 *  - a status reply (`OK`) is returned as the string `'OK'`,
 *  - integer replies are `int`, bulk replies `string`, multi-bulk replies `list<mixed>`,
 *  - a server error or transport failure throws (any {@see \Throwable}; the store wraps it),
 *  - the first argument of every command is the key (cluster routing relies on it),
 *  - no key prefix and no value serialisation is applied by the client.
 */
interface RedisClientInterface
{
    /** Sends one raw command, e.g. `call('SET', 'k', 'v', 'EX', '60')`. */
    public function call(string $command, string ...$args): mixed;

    /**
     * Runs a Lua script that touches exactly one key.
     *
     * @param list<string> $args the `ARGV` values
     */
    public function eval(string $script, string $key, array $args = []): mixed;
}
