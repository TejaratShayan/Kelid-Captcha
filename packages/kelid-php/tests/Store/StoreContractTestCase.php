<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store;

use Closure;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Store\StoreInterface;

/**
 * The behaviour every store must have; one concrete subclass per backend. Time dependent cases use
 * {@see self::advance()}: stores with an injectable clock move the fake clock, stores that rely on
 * the server clock (Redis) really sleep, so the cases use TTLs of one second.
 */
abstract class StoreContractTestCase extends TestCase
{
    /** Fake clock in unix milliseconds, started at the real time so server-side expiry agrees. */
    protected int $clockMs = 0;

    /** Builds a store; `$clock` is the fake clock to inject where the backend supports one. */
    abstract protected function makeStore(Closure $clock): StoreInterface;

    protected function setUp(): void
    {
        $this->clockMs = (int) floor(microtime(true) * 1000);
    }

    protected function advance(int $ms): void
    {
        $this->clockMs += $ms;
    }

    protected function store(): StoreInterface
    {
        return $this->makeStore(fn(): int => $this->clockMs);
    }

    /** Redis answers WRONGTYPE when a key is read as another type; the SQL and memory stores replace it. */
    protected function kindsMayShareAKey(): bool
    {
        return true;
    }

    protected function unique(): string
    {
        return 't' . bin2hex(random_bytes(8));
    }

    public function testSetGetDeleteAndNx(): void
    {
        $store = $this->store();
        $key = $this->unique();
        self::assertNull($store->get($key));
        self::assertTrue($store->set($key, 'a', 60, true));
        self::assertFalse($store->set($key, 'b', 60, true));
        self::assertSame('a', $store->get($key));
        self::assertTrue($store->set($key, 'c', 60));
        self::assertSame('c', $store->get($key));
        self::assertSame(1, $store->del($key, $this->unique()));
        self::assertNull($store->get($key));
        self::assertSame(0, $store->del());
        self::assertSame(0, $store->del($key));
    }

    public function testValuesAreStoredByteExact(): void
    {
        $store = $this->store();
        $key = $this->unique();
        foreach (['', '0', ' padded ', "line\nbreak", 'ключ-🔑-کلید', str_repeat('x', 70000), "tab\there", '1,2,3'] as $value) {
            self::assertTrue($store->set($key, $value, 60));
            self::assertSame($value, $store->get($key));
        }
        // Keys that differ only in case or trailing space are different keys.
        $a = $this->unique();
        $store->set($a . 'A', '1', 60);
        $store->set($a . 'a', '2', 60);
        $store->set($a . 'a ', '3', 60);
        self::assertSame('1', $store->get($a . 'A'));
        self::assertSame('2', $store->get($a . 'a'));
        self::assertSame('3', $store->get($a . 'a '));
    }

    public function testGetDelReturnsTheValueOnce(): void
    {
        $store = $this->store();
        $key = $this->unique();
        self::assertNull($store->getDel($key));
        $store->set($key, 'secret', 60);
        self::assertSame('secret', $store->getDel($key));
        self::assertNull($store->getDel($key));
        self::assertNull($store->get($key));
    }

    public function testGetDelIsSingleUseUnderRepeatedCalls(): void
    {
        $store = $this->store();
        $other = $this->store(); // a second handle on the same backend, like a second worker
        $key = $this->unique();
        $store->set($key, 'secret', 60);
        $results = [];
        for ($i = 0; $i < 30; ++$i) {
            $results[] = ($i % 2 === 0 ? $store : $other)->getDel($key);
        }
        self::assertCount(1, array_filter($results, static fn(?string $v): bool => $v === 'secret'));
        self::assertCount(29, array_filter($results, static fn(?string $v): bool => $v === null));
    }

    public function testGetDelOfAnExpiredValueIsNull(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $store->set($key, 'v', 1);
        $this->advance(1200);
        self::assertNull($store->getDel($key));
        self::assertNull($store->get($key));
    }

    public function testValuesExpireAfterTheirTtl(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $store->set($key, 'v', 1);
        $this->advance(500);
        self::assertSame('v', $store->get($key));
        $this->advance(700);
        self::assertNull($store->get($key));
    }

    public function testNxTakesOverAnExpiredKeyButNotALiveOne(): void
    {
        $store = $this->store();
        $key = $this->unique();
        self::assertTrue($store->set($key, 'old', 1, true));
        $this->advance(500);
        self::assertFalse($store->set($key, 'new', 60, true));
        self::assertSame('old', $store->get($key));
        $this->advance(700);
        self::assertTrue($store->set($key, 'new', 60, true));
        self::assertSame('new', $store->get($key));
        self::assertFalse($store->set($key, 'again', 60, true));
    }

    public function testDelCountsOnlyLiveKeys(): void
    {
        $store = $this->store();
        $live = $this->unique();
        $dead = $this->unique();
        $store->set($live, 'v', 60);
        $store->set($dead, 'v', 1);
        $this->advance(1200);
        self::assertSame(1, $store->del($live, $dead, $this->unique()));
    }

    public function testIncrCountsInOrder(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $values = [];
        for ($i = 0; $i < 40; ++$i) {
            $values[] = $store->incr($key, 60);
        }
        self::assertSame(range(1, 40), $values);
        self::assertSame('40', $store->get($key));
    }

    public function testIncrSetsTheTtlOnlyAtCreation(): void
    {
        $store = $this->store();
        $key = $this->unique();
        self::assertSame(1, $store->incr($key, 1));
        $this->advance(500);
        self::assertSame(2, $store->incr($key, 1)); // must not extend the life of the counter
        $this->advance(700);
        self::assertNull($store->get($key));
        self::assertSame(1, $store->incr($key, 1)); // expired: restarts at 1
        self::assertSame(2, $store->incr($key, 1));
    }

    public function testIncrReplacesAnExpiredCounterWithAFreshTtl(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $store->incr($key, 1);
        $store->incr($key, 1);
        $this->advance(1200);
        self::assertSame(1, $store->incr($key, 60));
        $this->advance(5000);
        // The new life is the long one: still there after the old ttl would have passed.
        self::assertSame(2, $store->incr($key, 60));
    }

    public function testWindowHitNeverExceedsTheLimit(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $now = $this->clockMs;
        $allowed = 0;
        $denied = [];
        for ($i = 0; $i < 30; ++$i) {
            $result = $store->windowHit($key, $now, 60_000, 10);
            if ($result['allowed']) {
                ++$allowed;
                self::assertSame($allowed, $result['count']);
                self::assertSame(0, $result['retryAfterMs']);
            } else {
                $denied[] = $result;
            }
        }
        self::assertSame(10, $allowed);
        self::assertCount(20, $denied);
        foreach ($denied as $result) {
            self::assertSame(10, $result['count']);
            self::assertGreaterThan(0, $result['retryAfterMs']);
            self::assertLessThanOrEqual(60_000, $result['retryAfterMs']);
        }
        // After the window passes the oldest events leave and callers are allowed again.
        self::assertTrue($store->windowHit($key, $now + 61_000, 60_000, 10)['allowed']);
    }

    public function testWindowHitReportsWhenTheOldestEventLeaves(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $now = $this->clockMs;
        self::assertTrue($store->windowHit($key, $now, 10_000, 2)['allowed']);
        self::assertTrue($store->windowHit($key, $now + 1000, 10_000, 2)['allowed']);
        $denied = $store->windowHit($key, $now + 4000, 10_000, 2);
        self::assertFalse($denied['allowed']);
        self::assertSame(2, $denied['count']);
        self::assertSame(6000, $denied['retryAfterMs']); // oldest (now) + window - (now + 4000)
        // A denied hit records nothing: once the oldest leaves, exactly one slot is free.
        self::assertTrue($store->windowHit($key, $now + 10_500, 10_000, 2)['allowed']);
        self::assertFalse($store->windowHit($key, $now + 10_600, 10_000, 2)['allowed']);
    }

    public function testWindowHitRetryAfterIsAtLeastOneMillisecond(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $now = $this->clockMs;
        $store->windowHit($key, $now, 1000, 1);
        $denied = $store->windowHit($key, $now + 999, 1000, 1);
        self::assertFalse($denied['allowed']);
        self::assertSame(1, $denied['retryAfterMs']);
    }

    public function testWindowLogAddsCountsAndCapsEntries(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $now = $this->clockMs;
        for ($i = 0; $i < 6; ++$i) {
            $store->windowAdd($key, $now - $i * 1000, 3_600_000, 5);
        }
        self::assertSame(5, $store->windowCount($key, $now - 10_000));
        self::assertSame(2, $store->windowCount($key, $now - 1500));
        self::assertSame(0, $store->windowCount($this->unique(), 0));
        // The cap keeps the newest entries: the oldest one ($now - 5000) is gone.
        self::assertSame(5, $store->windowCount($key, $now - 5500));
        self::assertSame(1, $store->windowCount($key, $now));
    }

    public function testWindowAddDropsEventsOlderThanTheRetention(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $now = $this->clockMs;
        $store->windowAdd($key, $now - 5000, 10_000, 100);
        $store->windowAdd($key, $now, 2000, 100); // retention 2 s: the 5 s old event goes
        self::assertSame(1, $store->windowCount($key, 0));
    }

    public function testWindowAddWithAZeroCapKeepsTheNewestEvent(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $now = $this->clockMs;
        $store->windowAdd($key, $now, 60_000, 0);
        $store->windowAdd($key, $now + 1, 60_000, 0);
        self::assertSame(1, $store->windowCount($key, 0));
    }

    public function testWindowCountSinceIsInclusive(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $now = $this->clockMs;
        $store->windowAdd($key, $now, 60_000, 10);
        self::assertSame(1, $store->windowCount($key, $now));
        self::assertSame(0, $store->windowCount($key, $now + 1));
    }

    public function testDistinctSetCountsStopsAtTheCapAndAnswersMembership(): void
    {
        $store = $this->store();
        $key = $this->unique();
        self::assertSame(1, $store->distinctAdd($key, 'a', 60, 3));
        self::assertSame(1, $store->distinctAdd($key, 'a', 60, 3)); // @phpstan-ignore staticMethod.alreadyNarrowedType
        self::assertSame(2, $store->distinctAdd($key, 'b', 60, 3));
        self::assertSame(3, $store->distinctAdd($key, 'c', 60, 3));
        self::assertSame(3, $store->distinctAdd($key, 'd', 60, 3));
        self::assertSame(3, $store->distinctCount($key));
        self::assertTrue($store->distinctHas($key, 'c'));
        self::assertFalse($store->distinctHas($key, 'd'));
        self::assertSame(0, $store->distinctCount($this->unique()));
        self::assertFalse($store->distinctHas($this->unique(), 'a'));
    }

    public function testDistinctMembersAreExactStrings(): void
    {
        $store = $this->store();
        $key = $this->unique();
        foreach (['1', '01', '', ' ', 'A', 'a', 'a,b', "x\ny", '🔑'] as $member) {
            $store->distinctAdd($key, $member, 60, 100);
        }
        self::assertSame(9, $store->distinctCount($key));
        self::assertTrue($store->distinctHas($key, '01'));
        self::assertTrue($store->distinctHas($key, ''));
        self::assertFalse($store->distinctHas($key, 'b'));
    }

    public function testDistinctSetExpiresAfterTheLastAdd(): void
    {
        $store = $this->store();
        $key = $this->unique();
        $store->distinctAdd($key, 'a', 1, 10);
        $this->advance(700);
        $store->distinctAdd($key, 'b', 1, 10); // refreshes the expiry
        $this->advance(700);
        self::assertSame(2, $store->distinctCount($key));
        $this->advance(500);
        self::assertSame(0, $store->distinctCount($key));
        self::assertFalse($store->distinctHas($key, 'a'));
        self::assertSame(1, $store->distinctAdd($key, 'c', 60, 10));
    }

    public function testDeleteRemovesWindowsAndSetsToo(): void
    {
        $store = $this->store();
        $window = $this->unique();
        $set = $this->unique();
        $store->windowAdd($window, $this->clockMs, 60_000, 10);
        $store->distinctAdd($set, 'm', 60, 10);
        self::assertSame(2, $store->del($window, $set));
        self::assertSame(0, $store->windowCount($window, 0));
        self::assertSame(0, $store->distinctCount($set));
    }

    public function testOverwritingAKeyOfAnotherKindStartsFresh(): void
    {
        if (!$this->kindsMayShareAKey()) {
            self::markTestSkipped('This backend (Redis) keeps typed keys; callers namespace keys per kind.');
        }
        $store = $this->store();
        $key = $this->unique();
        $store->windowAdd($key, $this->clockMs, 60_000, 10);
        self::assertNull($store->get($key));
        self::assertTrue($store->set($key, 'plain', 60));
        self::assertSame('plain', $store->get($key));
        self::assertSame(0, $store->windowCount($key, 0));
    }

    public function testIndependentKeysDoNotInterfere(): void
    {
        $store = $this->store();
        $a = $this->unique();
        $b = $this->unique();
        $store->incr($a, 60);
        $store->incr($a, 60);
        $store->incr($b, 60);
        self::assertSame('2', $store->get($a));
        self::assertSame('1', $store->get($b));
        $wa = $this->unique();
        $wb = $this->unique();
        for ($i = 0; $i < 3; ++$i) {
            $store->windowHit($wa, $this->clockMs, 60_000, 3);
        }
        self::assertTrue($store->windowHit($wb, $this->clockMs, 60_000, 3)['allowed']);
        self::assertFalse($store->windowHit($wa, $this->clockMs, 60_000, 3)['allowed']);
    }
}
