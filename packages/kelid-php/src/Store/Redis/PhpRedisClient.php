<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Redis;

use Redis;
use RedisCluster;
use RedisException;
use RuntimeException;
use TejaratShayan\Kelid\Exception\ConfigException;

/**
 * Adapter for the phpredis extension (`\Redis` or `\RedisCluster`).
 *
 * The client must not use `OPT_PREFIX` or a serializer: the store adds its own prefix and sends
 * plain strings. Set socket timeouts when you connect (see docs/stores.md), for example
 * `$redis->connect($host, $port, 1.0, null, 0, 1.0)` (connect timeout) and
 * `$redis->setOption(\Redis::OPT_READ_TIMEOUT, 1.0)`.
 */
final class PhpRedisClient implements RedisClientInterface
{
    public function __construct(private readonly Redis|RedisCluster $client)
    {
        try {
            $serializer = $client->getOption(Redis::OPT_SERIALIZER);
            $prefix = $client->getOption(Redis::OPT_PREFIX);
        } catch (RedisException) {
            return; // not connected yet: the options cannot be read, the first command reports the outage
        }
        if ($serializer !== Redis::SERIALIZER_NONE && $serializer !== false) {
            throw new ConfigException('The phpredis client must not use a serializer (OPT_SERIALIZER).');
        }
        if (\is_string($prefix) && $prefix !== '') {
            throw new ConfigException('The phpredis client must not use OPT_PREFIX; pass the prefix to RedisStore.');
        }
    }

    public function call(string $command, string ...$args): mixed
    {
        if ($this->client instanceof RedisCluster) {
            $result = $this->client->rawCommand($args[0] ?? '', $command, ...$args);
        } else {
            $result = $this->client->rawCommand($command, ...$args);
        }

        return $this->normalise($result, $command);
    }

    public function eval(string $script, string $key, array $args = []): mixed
    {
        $result = $this->client->eval($script, [$key, ...$args], 1);

        return $this->normalise($result, 'EVAL');
    }

    private function normalise(mixed $result, string $command): mixed
    {
        if ($result === false) {
            $error = $this->client->getLastError();
            if (\is_string($error) && $error !== '') {
                $this->client->clearLastError();

                throw new RuntimeException($error);
            }

            return null;
        }

        // phpredis returns a status reply as true; the adapter contract says the string OK.
        return $result === true ? 'OK' : $result;
    }
}
