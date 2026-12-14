<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\RateLimit;

use InvalidArgumentException;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Exception\StoreException;
use TejaratShayan\Kelid\RateLimit\RateLimiter;
use TejaratShayan\Kelid\RateLimit\RateLimitRule;
use TejaratShayan\Kelid\RateLimit\RequestKeys;
use TejaratShayan\Kelid\Store\KeyHash;
use TejaratShayan\Kelid\Store\MemoryStore;
use TejaratShayan\Kelid\Tests\Support\RecordingStore;
use Throwable;

final class RateLimiterTest extends TestCase
{
    private int $now = 1_700_000_000_000;

    private function clock(): int
    {
        return $this->now;
    }

    public function testAllowsLimitEventsPerSlidingWindowAndReportsWhenToRetry(): void
    {
        $limiter = new RateLimiter(new MemoryStore($this->clock(...)), ['sms' => new RateLimitRule(3, 60)], clock: $this->clock(...));
        self::assertSame(2, $limiter->consume('sms', '1.1.1.1')->remaining);
        $this->now += 10_000;
        $limiter->consume('sms', '1.1.1.1');
        $limiter->consume('sms', '1.1.1.1');
        $denied = $limiter->consume('sms', '1.1.1.1');
        self::assertFalse($denied->allowed);
        self::assertSame(50, $denied->retryAfterSeconds);
        self::assertSame(0, $denied->remaining);
        // Other keys are independent; refused events are not counted.
        self::assertTrue($limiter->consume('sms', '2.2.2.2')->allowed);
        $this->now += 50_001;
        self::assertTrue($limiter->consume('sms', '1.1.1.1')->allowed);
    }

    public function testConsumeAllStopsAtFirstRefusalAndSkipsMissingKeys(): void
    {
        $limiter = new RateLimiter(new MemoryStore($this->clock(...)), ['ip' => new RateLimitRule(1, 60), 'device' => new RateLimitRule(1, 60)], clock: $this->clock(...));
        self::assertTrue($limiter->consumeAll([['ip', '1.1.1.1'], ['device', null], ['device', '']])->allowed);
        $second = $limiter->consumeAll([['ip', '1.1.1.1'], ['device', 'd']]);
        self::assertFalse($second->allowed);
        self::assertSame('ip', $second->rule);
        // The device was never consumed, because the first pair refused.
        self::assertTrue($limiter->consume('device', 'd')->allowed);
    }

    public function testConsumeAllWithNothingToConsumeIsAllowed(): void
    {
        $limiter = new RateLimiter(new MemoryStore(), ['ip' => new RateLimitRule(1, 60)]);
        $result = $limiter->consumeAll([['ip', null]]);
        self::assertTrue($result->allowed);
        self::assertSame(INF, $result->remaining);
    }

    public function testKeysAreHashedBeforeTheyReachTheStore(): void
    {
        $store = new RecordingStore($this->clock(...));
        $limiter = new RateLimiter($store, ['a' => new RateLimitRule(1, 60)], clock: $this->clock(...));
        $limiter->consume('a', 'user@example.com');
        self::assertSame([['windowHit', 'rl:a:' . KeyHash::of('user@example.com'), $this->now, 60_000, 1]], $store->calls);
        self::assertStringNotContainsString('example', (string) json_encode($store->calls));
        self::assertSame(24, \strlen(KeyHash::of('x')));
    }

    public function testRuleValidation(): void
    {
        $this->expectException(InvalidArgumentException::class);
        new RateLimitRule(0, 60);
    }

    public function testWindowMustBeAtLeastOneSecond(): void
    {
        $this->expectException(InvalidArgumentException::class);
        new RateLimitRule(1, 0);
    }

    public function testUnknownRuleAndInvalidModeAreProgrammingErrors(): void
    {
        $limiter = new RateLimiter(new MemoryStore(), ['a' => new RateLimitRule(1, 60)]);
        try {
            $limiter->consume('nope', 'k');
            self::fail('expected an exception');
        } catch (InvalidArgumentException $e) {
            self::assertStringContainsString('nope', $e->getMessage());
        }
        $this->expectException(InvalidArgumentException::class);
        new RateLimiter(new MemoryStore(), [], 'maybe');
    }

    public function testStoreFailureDeniesByDefaultAndNeverThrows(): void
    {
        $store = new RecordingStore($this->clock(...));
        $store->down = true;
        $errors = [];
        $limiter = new RateLimiter($store, ['a' => new RateLimitRule(1, 60), 'b' => new RateLimitRule(1, 10)], onError: function (Throwable $e) use (&$errors): void {
            $errors[] = $e;
        });
        $a = $limiter->consume('a', 'k');
        self::assertFalse($a->allowed);
        self::assertSame(30, $a->retryAfterSeconds);
        self::assertSame(10, $limiter->consume('b', 'k')->retryAfterSeconds);
        self::assertCount(2, $errors);
        self::assertInstanceOf(StoreException::class, $errors[0]);
    }

    public function testStoreFailureCanAllowForAvailability(): void
    {
        $store = new RecordingStore($this->clock(...));
        $store->down = true;
        $limiter = new RateLimiter($store, ['a' => new RateLimitRule(1, 60)], 'allow');
        $result = $limiter->consume('a', 'k');
        self::assertTrue($result->allowed);
        self::assertSame(0, $result->retryAfterSeconds);
    }

    public function testNeverExceedsTheLimitForRepeatedCallsAtOneInstant(): void
    {
        $limiter = new RateLimiter(new MemoryStore($this->clock(...)), ['a' => new RateLimitRule(7, 60)], clock: $this->clock(...));
        $allowed = 0;
        for ($i = 0; $i < 50; ++$i) {
            $allowed += $limiter->consume('a', 'k')->allowed ? 1 : 0;
        }
        self::assertSame(7, $allowed);
    }

    public function testDimensionKeysIncludeThePrefix(): void
    {
        self::assertSame(
            ['ip' => '203.0.113.77', 'ipPrefix' => '203.0.113.0/24', 'device' => 'd', 'account' => 'a'],
            (new RequestKeys('203.0.113.77', 'd', 'a'))->dimensionKeys(),
        );
        self::assertSame([], (new RequestKeys())->dimensionKeys());
        self::assertSame(['ip' => 'x', 'ipPrefix' => 'x'], (new RequestKeys('x'))->dimensionKeys());
    }
}
