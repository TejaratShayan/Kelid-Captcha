<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Redis;

use InvalidArgumentException;
use RuntimeException;

/**
 * Adapter for Predis (`Predis\Client`, single node, sentinel or cluster). Predis is not
 * referenced at class-load time, only the instance you pass is used. Do not enable the Predis
 * `prefix` option: the store adds its own prefix. Set `timeout` and `read_write_timeout` in the
 * connection parameters (see docs/stores.md).
 */
final class PredisClient implements RedisClientInterface
{
    /**
     * @param \Predis\Client $client a Predis client (single node, sentinel or cluster)
     */
    public function __construct(private readonly object $client)
    {
        if (!method_exists($client, 'executeRaw')) { // @phpstan-ignore function.alreadyNarrowedType
            throw new InvalidArgumentException('PredisClient needs a Predis\\Client instance.');
        }
    }

    public function call(string $command, string ...$args): mixed
    {
        $list = array_values($args);

        return $this->raw([$command, ...$list]);
    }

    public function eval(string $script, string $key, array $args = []): mixed
    {
        return $this->raw(['EVAL', $script, '1', $key, ...$args]);
    }

    /**
     * @param list<string> $arguments
     */
    private function raw(array $arguments): mixed
    {
        $error = null;
        $result = $this->client->executeRaw($arguments, $error);
        if ($error) {
            throw new RuntimeException(\is_string($result) ? $result : 'Redis error reply');
        }

        return $result;
    }
}
