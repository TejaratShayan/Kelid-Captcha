<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Redis;

use Redis;
use RedisException;
use TejaratShayan\Kelid\Store\Redis\PhpRedisClient;
use TejaratShayan\Kelid\Store\Redis\RedisClientInterface;
use TejaratShayan\Kelid\Tests\Store\Support\TestConnections;

/** ext-redis against a real server; skipped without the extension or KELID_TEST_REDIS_URL. */
final class PhpRedisStoreTest extends RedisStoreTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        if (!\extension_loaded('redis')) {
            self::markTestSkipped('ext-redis is not available.');
        }
        if (TestConnections::redis() === null) {
            self::markTestSkipped('Set KELID_TEST_REDIS_URL to run the Redis store tests.');
        }
    }

    protected function client(): RedisClientInterface
    {
        $config = TestConnections::redis();
        \assert($config !== null);
        $redis = new Redis();
        $redis->connect($config['host'], $config['port'], 1.0, null, 0, 1.0);
        $redis->setOption(Redis::OPT_READ_TIMEOUT, 2.0);
        $redis->select($config['db']);

        return new PhpRedisClient($redis);
    }

    public function testRefusesAClientWithAPrefixOrSerializer(): void
    {
        $config = TestConnections::redis();
        \assert($config !== null);
        $redis = new Redis();
        $redis->connect($config['host'], $config['port'], 1.0);
        $redis->setOption(Redis::OPT_PREFIX, 'x:');
        $this->expectException(\TejaratShayan\Kelid\Exception\ConfigException::class);
        new PhpRedisClient($redis);
    }

    public function testAnUnreachableServerIsAStoreException(): void
    {
        $redis = new Redis();
        try {
            $redis->connect('127.0.0.1', 1, 0.2);
        } catch (RedisException) {
            // phpredis throws on a refused connection; the store sees the failure on first use.
        }
        $store = new \TejaratShayan\Kelid\Store\Redis\RedisStore(new PhpRedisClient($redis));
        $this->expectException(\TejaratShayan\Kelid\Exception\StoreException::class);
        $store->get('k');
    }
}
