<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Redis;

use TejaratShayan\Kelid\Store\Redis\PredisClient;
use TejaratShayan\Kelid\Store\Redis\RedisClientInterface;
use TejaratShayan\Kelid\Tests\Store\Support\TestConnections;

/** Predis against a real server; skipped without Predis or KELID_TEST_REDIS_URL. */
final class PredisStoreTest extends RedisStoreTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        if (!class_exists(\Predis\Client::class)) {
            self::markTestSkipped('predis/predis is not installed.');
        }
        if (TestConnections::redis() === null) {
            self::markTestSkipped('Set KELID_TEST_REDIS_URL to run the Redis store tests.');
        }
    }

    protected function client(): RedisClientInterface
    {
        $config = TestConnections::redis();
        \assert($config !== null);

        return new PredisClient(new \Predis\Client([
            'scheme' => 'tcp',
            'host' => $config['host'],
            'port' => $config['port'],
            'database' => $config['db'],
            'timeout' => 1.0,
            'read_write_timeout' => 2.0,
        ]));
    }
}
