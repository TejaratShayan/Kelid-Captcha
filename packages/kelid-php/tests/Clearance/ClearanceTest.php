<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Clearance;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\KelidProof;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Clearance\Clearance;
use TejaratShayan\Kelid\Clearance\ClearanceEndReason;
use TejaratShayan\Kelid\Clearance\ClearanceScope;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\Risk;
use TejaratShayan\Kelid\Risk\RiskAssessment;
use TejaratShayan\Kelid\Risk\RiskContext;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Risk\RiskOutcome;
use TejaratShayan\Kelid\Tests\Support\RecordingStore;
use Throwable;

final class ClearanceTest extends TestCase
{
    private int $now = 1_700_000_000_000;

    private RecordingStore $store;

    /** @var list<Throwable> */
    private array $errors = [];

    protected function setUp(): void
    {
        $this->store = new RecordingStore(fn(): int => $this->now);
        $this->errors = [];
    }

    private function clearance(?Risk $risk = null, int $ttl = 1800, int $budget = 3): Clearance
    {
        return new Clearance(
            $this->store,
            $risk,
            $ttl,
            $budget,
            static fn(string $action): string => str_ends_with($action, '-sms') ? 'sms' : $action,
            clock: fn(): int => $this->now,
            onError: function (Throwable $e): void {
                $this->errors[] = $e;
            },
        );
    }

    private function proof(Level $level = Level::Captcha, bool $accessible = false): KelidProof
    {
        return new KelidProof('send-sms', $level, PuzzleType::Slider, null, $this->now, $accessible, null);
    }

    /**
     * @param list<string> $reasons
     */
    private function assessment(int $score = 0, bool $underAttack = false, array $reasons = [], bool $degraded = false): RiskAssessment
    {
        return new RiskAssessment($score, RiskLevel::Allow, $reasons, $underAttack, $degraded);
    }

    private function scope(string $action = 'send-sms'): ClearanceScope
    {
        return new ClearanceScope($action, '203.0.113.9', 'dev-1', null, 'bob');
    }

    public function testSolvedPuzzleClearsFollowingActionsOfTheFamily(): void
    {
        $clearance = $this->clearance();
        self::assertTrue($clearance->enabled);
        self::assertFalse($clearance->check($this->scope(), $this->assessment()));
        self::assertTrue($clearance->grant($this->proof(), $this->scope(), $this->assessment(30)));
        self::assertTrue($clearance->check($this->scope(), $this->assessment(30)));
        self::assertTrue($clearance->check($this->scope('verify-sms'), $this->assessment(30)));
        self::assertFalse($clearance->check($this->scope('login'), $this->assessment(30)));
        // Another address in the same /24 shares the clearance, another network does not.
        self::assertTrue($clearance->check(new ClearanceScope('send-sms', '203.0.113.200', 'dev-1'), $this->assessment(30)));
        self::assertFalse($clearance->check(new ClearanceScope('send-sms', '198.51.100.9', 'dev-1'), $this->assessment(30)));
        self::assertTrue($clearance->check(new ClearanceScope('send-sms', '203.0.113.9', 'dev-1', null, 'other-account'), $this->assessment(30)));
    }

    public function testNoGrantWithoutDeviceOrWithWrongProofOrDegradedOrAutomated(): void
    {
        $clearance = $this->clearance();
        self::assertFalse($clearance->grant($this->proof(), new ClearanceScope('send-sms', '203.0.113.9', null), $this->assessment()));
        self::assertFalse($clearance->grant($this->proof(Level::Pow), $this->scope(), $this->assessment()));
        self::assertFalse($clearance->grant($this->proof(Level::Checkbox), $this->scope(), $this->assessment()));
        self::assertFalse($clearance->grant($this->proof(accessible: true), $this->scope(), $this->assessment()));
        self::assertFalse($clearance->grant($this->proof(), $this->scope(), $this->assessment(degraded: true)));
        foreach (['webdriver', 'untrusted', 'tampered', 'automationUserAgent', 'missingJs', 'fastFill'] as $reason) {
            self::assertFalse($clearance->grant($this->proof(), $this->scope(), $this->assessment(reasons: [$reason])), $reason);
        }
        self::assertSame([], $this->store->calls);
        self::assertFalse($this->clearance(null, 0)->grant($this->proof(), $this->scope(), $this->assessment()));
        self::assertFalse($this->clearance(null, 0)->enabled);
    }

    public function testCostlyBudgetIncludesThePuzzleThatEarnedIt(): void
    {
        $clearance = $this->clearance(null, 1800, 3);
        self::assertTrue($clearance->grant($this->proof(), $this->scope(), $this->assessment(), 1));
        self::assertTrue($clearance->check($this->scope(), $this->assessment(), 1));
        self::assertTrue($clearance->check($this->scope(), $this->assessment(), 1));
        // The fourth costly action needs a new puzzle, and the clearance is gone.
        self::assertFalse($clearance->check($this->scope(), $this->assessment(), 1));
        self::assertFalse($clearance->check($this->scope(), $this->assessment(), 0));
        $this->now += 1; // a new grant time gets a fresh budget counter
        self::assertTrue($clearance->grant($this->proof(), $this->scope(), $this->assessment(), 1));
        self::assertTrue($clearance->check($this->scope(), $this->assessment(), 1));
    }

    public function testCheapActionsDoNotSpendTheBudget(): void
    {
        $clearance = $this->clearance(null, 1800, 1);
        $clearance->grant($this->proof(), $this->scope(), $this->assessment());
        for ($i = 0; $i < 5; ++$i) {
            self::assertTrue($clearance->check($this->scope(), $this->assessment()));
        }
    }

    public function testHostileCostsNeverPassForFreeAndNeverSpin(): void
    {
        $clearance = $this->clearance(null, 1800, 3);
        foreach ([NAN, INF, 1e12] as $cost) {
            $clearance->grant($this->proof(), $this->scope(), $this->assessment(), 1);
            $started = microtime(true);
            self::assertFalse($clearance->check($this->scope(), $this->assessment(), $cost));
            self::assertLessThan(0.5, microtime(true) - $started);
        }
        // At most budget + 1 increments per call, whatever the cost (plus one generation counter per grant).
        $incrs = array_filter($this->store->calls, static fn(array $c): bool => $c[0] === 'incr');
        self::assertLessThanOrEqual(5 + 3 * 4 + 3, \count($incrs));
    }

    public function testEndsWhenSomethingSuspiciousHappened(): void
    {
        $clearance = $this->clearance();
        $grant = fn(int $score = 30) => $clearance->grant($this->proof(), $this->scope(), $this->assessment($score));

        $grant();
        self::assertFalse($clearance->check($this->scope(), $this->assessment(30, reasons: ['webdriver'])), 'automation');
        self::assertFalse($clearance->check($this->scope(), $this->assessment(30)), 'deleted by the previous check');

        $grant();
        self::assertFalse($clearance->check($this->scope(), $this->assessment(30, underAttack: true)), 'attack mode');

        $grant();
        self::assertTrue($clearance->check($this->scope(), $this->assessment(55)), 'a rise within the margin is fine');
        self::assertFalse($clearance->check($this->scope(), $this->assessment(56)), 'score rise beyond 25');

        $grant();
        self::assertFalse($clearance->check($this->scope(), $this->assessment(30, degraded: true)), 'degraded is not honoured');
        self::assertTrue($clearance->check($this->scope(), $this->assessment(30)), '...and does not delete it');
    }

    public function testNewFailuresSinceTheGrantEndTheClearance(): void
    {
        $risk = new Risk($this->store, [], fn(): int => $this->now);
        $clearance = $this->clearance($risk);
        $keys = new RiskKeys('203.0.113.9', 'bob');
        $context = new RiskContext(new ClientSignals('dev-1'));
        $risk->recordOutcome('login', $keys, RiskOutcome::Failure, $context);
        $this->now += 1000;
        $clearance->grant($this->proof(), $this->scope(), $this->assessment());
        $this->now += 1000;
        self::assertTrue($clearance->check($this->scope(), $this->assessment()), 'failures before the grant do not count');
        for ($i = 0; $i < 2; ++$i) {
            $risk->recordOutcome('login', $keys, RiskOutcome::Failure, $context);
        }
        self::assertTrue($clearance->check($this->scope(), $this->assessment()), 'two new failures are tolerated');
        $risk->recordOutcome('login', $keys, RiskOutcome::Failure, $context);
        self::assertFalse($clearance->check($this->scope(), $this->assessment()));
    }

    public function testStoreFailuresAreFailSafeAndNeverThrow(): void
    {
        $clearance = $this->clearance();
        $clearance->grant($this->proof(), $this->scope(), $this->assessment());
        $this->store->down = true;
        self::assertFalse($clearance->check($this->scope(), $this->assessment()));
        self::assertFalse($clearance->grant($this->proof(), $this->scope(), $this->assessment()));
        $clearance->revoke($this->scope());
        self::assertCount(3, $this->errors);
        $this->store->down = false;
        self::assertTrue($clearance->check($this->scope(), $this->assessment()), 'nothing was deleted by the outage');
    }

    public function testRevokeEndsTheClearance(): void
    {
        $clearance = $this->clearance();
        $clearance->grant($this->proof(), $this->scope(), $this->assessment());
        $clearance->revoke($this->scope('verify-sms'), ClearanceEndReason::Block);
        self::assertFalse($clearance->check($this->scope(), $this->assessment()));
    }

    public function testExpiresAfterTheTtl(): void
    {
        $clearance = $this->clearance(null, 600);
        $clearance->grant($this->proof(), $this->scope(), $this->assessment());
        $this->now += 599_000;
        self::assertTrue($clearance->check($this->scope(), $this->assessment()));
        $this->now += 2_000;
        self::assertFalse($clearance->check($this->scope(), $this->assessment()));
    }

    public function testMalformedStoredRecordIsNotHonoured(): void
    {
        $clearance = $this->clearance();
        $clearance->grant($this->proof(), $this->scope(), $this->assessment());
        $key = (string) array_values(array_filter($this->store->calls, static fn(array $c): bool => $c[0] === 'set'))[0][1];
        $this->store->set($key, '{"grantedAtMs":"x"}', 60);
        self::assertFalse($clearance->check($this->scope(), $this->assessment()));
        self::assertCount(1, $this->errors);
    }

    public function testRegrantInTheSameMillisecondStartsAFreshBudget(): void
    {
        $clearance = $this->clearance(null, 1800, 3);
        self::assertTrue($clearance->grant($this->proof(), $this->scope(), $this->assessment(), 1));
        self::assertTrue($clearance->check($this->scope(), $this->assessment(), 1));
        self::assertTrue($clearance->check($this->scope(), $this->assessment(), 1));
        self::assertFalse($clearance->check($this->scope(), $this->assessment(), 1));
        // Same clock value: a budget keyed by the grant time alone would still be used up.
        self::assertTrue($clearance->grant($this->proof(), $this->scope(), $this->assessment(), 1));
        self::assertTrue($clearance->check($this->scope(), $this->assessment(), 1));
        self::assertTrue($clearance->check($this->scope(), $this->assessment(), 1));
        self::assertFalse($clearance->check($this->scope(), $this->assessment(), 1));
    }

    public function testHonoursRecordsWrittenBeforeTheGenerationExisted(): void
    {
        $clearance = $this->clearance(null, 1800, 3);
        $clearance->grant($this->proof(), $this->scope(), $this->assessment());
        $key = (string) array_values(array_filter($this->store->calls, static fn(array $c): bool => $c[0] === 'set'))[0][1];
        $this->store->set($key, json_encode(['grantedAtMs' => $this->now, 'score' => 0, 'underAttack' => false], JSON_THROW_ON_ERROR), 600);
        for ($i = 0; $i < 3; ++$i) {
            self::assertTrue($clearance->check($this->scope(), $this->assessment(), 1));
        }
        self::assertFalse($clearance->check($this->scope(), $this->assessment(), 1));
        self::assertSame([], $this->errors);
    }
}
