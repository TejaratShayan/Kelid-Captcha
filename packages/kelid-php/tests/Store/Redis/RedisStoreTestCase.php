<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Redis;

use Closure;
use RuntimeException;
use TejaratShayan\Kelid\Store\Redis\RedisClientInterface;
use TejaratShayan\Kelid\Store\Redis\RedisStore;
use TejaratShayan\Kelid\Store\StoreInterface;
use TejaratShayan\Kelid\Tests\Store\StoreContractTestCase;

/** Redis has no injectable clock: time passes for real (TTLs in the contract are one second). */
abstract class RedisStoreTestCase extends StoreContractTestCase
{
    protected string $prefix = '';

    abstract protected function client(): RedisClientInterface;

    protected function setUp(): void
    {
        parent::setUp();
        $this->prefix = 'kelid-test-' . bin2hex(random_bytes(6)) . ':';
    }

    protected function makeStore(Closure $clock): StoreInterface
    {
        return new RedisStore($this->client(), $this->prefix);
    }

    protected function kindsMayShareAKey(): bool
    {
        return false;
    }

    protected function advance(int $ms): void
    {
        usleep($ms * 1000);
        parent::advance($ms);
    }

    public function testKeysAreNamespacedByThePrefix(): void
    {
        $a = new RedisStore($this->client(), $this->prefix . 'a:');
        $b = new RedisStore($this->client(), $this->prefix . 'b:');
        $a->set('k', 'from-a', 60);
        self::assertNull($b->get('k'));
        self::assertTrue($b->set('k', 'from-b', 60, true));
        self::assertSame('from-a', $a->get('k'));
    }

    public function testGetDelWorksWithTheLuaFallback(): void
    {
        $real = $this->client();
        $fallback = new class ($real) implements RedisClientInterface {
            public int $getDelCalls = 0;

            public function __construct(private readonly RedisClientInterface $inner) {}

            public function call(string $command, string ...$args): mixed
            {
                if ($command === 'GETDEL') {
                    ++$this->getDelCalls;

                    throw new RuntimeException("ERR unknown command 'GETDEL'");
                }

                return $this->inner->call($command, ...$args);
            }

            public function eval(string $script, string $key, array $args = []): mixed
            {
                return $this->inner->eval($script, $key, $args);
            }
        };
        $store = new RedisStore($fallback, $this->prefix);
        $store->set('a', 'v', 60);
        self::assertSame('v', $store->getDel('a'));
        self::assertNull($store->getDel('a'));
        self::assertSame(1, $fallback->getDelCalls); // remembered after the first miss
    }

    public function testFailuresAreWrappedWithoutLeakingDetails(): void
    {
        $broken = new class implements RedisClientInterface {
            public function call(string $command, string ...$args): mixed
            {
                throw new RuntimeException('connect to redis://user:hunter2@10.0.0.1 failed');
            }

            public function eval(string $script, string $key, array $args = []): mixed
            {
                throw new RuntimeException('NOAUTH password=hunter2');
            }
        };
        $store = new RedisStore($broken);
        foreach ([static fn() => $store->get('k'), static fn() => $store->incr('k', 5)] as $call) {
            try {
                $call();
                self::fail('Expected a StoreException.');
            } catch (\TejaratShayan\Kelid\Exception\StoreException $e) {
                self::assertStringNotContainsString('hunter2', $e->getMessage());
                self::assertNull($e->getPrevious());
            }
        }
    }
}
