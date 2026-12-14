<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store;

use Closure;
use InvalidArgumentException;
use TejaratShayan\Kelid\Store\MemoryStore;
use TejaratShayan\Kelid\Store\StoreInterface;

final class MemoryStoreTest extends StoreContractTestCase
{
    protected function makeStore(Closure $clock): StoreInterface
    {
        return new MemoryStore($clock);
    }

    public function testIsBoundedByMaxKeys(): void
    {
        $store = new MemoryStore(fn(): int => $this->clockMs, 50);
        for ($i = 0; $i < 400; ++$i) {
            $store->set('k' . $i, 'v', 600);
        }
        self::assertLessThanOrEqual(300, $store->size());
        self::assertSame('v', $store->get('k399'));
        self::assertNull($store->get('k0'));
    }

    public function testSweepDropsAbandonedKeys(): void
    {
        $store = new MemoryStore(fn(): int => $this->clockMs);
        for ($i = 0; $i < 100; ++$i) {
            $store->set('k' . $i, 'v', 1);
        }
        $this->advance(2000);
        self::assertSame(100, $store->purgeExpired());
        self::assertSame(0, $store->size());
    }

    public function testRejectsAnInvalidBound(): void
    {
        $this->expectException(InvalidArgumentException::class);
        new MemoryStore(null, 0);
    }

    public function testDefaultClockIsTheWallClock(): void
    {
        $store = new MemoryStore();
        $store->set('k', 'v', 60);
        self::assertSame('v', $store->get('k'));
    }
}
