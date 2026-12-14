<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Risk;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Exception\StoreException;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\Risk;
use TejaratShayan\Kelid\Risk\RiskContext;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Risk\RiskOutcome;
use TejaratShayan\Kelid\Store\KeyHash;
use TejaratShayan\Kelid\Tests\Support\RecordingStore;
use Throwable;

final class RiskTest extends TestCase
{
    private const BROWSER = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120 Safari/537.36';

    private int $now = 1_700_000_000_000;

    private RecordingStore $store;

    /** @var list<Throwable> */
    private array $errors = [];

    protected function setUp(): void
    {
        $this->store = new RecordingStore(fn(): int => $this->now);
        $this->errors = [];
    }

    /**
     * @param array<array-key, mixed> $config
     */
    private function risk(array $config = []): Risk
    {
        return new Risk($this->store, $config, fn(): int => $this->now, function (Throwable $e): void {
            $this->errors[] = $e;
        });
    }

    private function human(string $device = 'dev-1'): RiskContext
    {
        return new RiskContext(new ClientSignals($device, 5000, jsOk: true), self::BROWSER);
    }

    public function testFailuresRaiseTheScoreOfTheAccountAndRecoveryForgetsThem(): void
    {
        $risk = $this->risk();
        $keys = new RiskKeys('203.0.113.7', 'bob', 'bob');
        for ($i = 0; $i < 3; ++$i) {
            $risk->recordOutcome('login', $keys, RiskOutcome::Failure, $this->human());
        }
        $before = $risk->assess('login', $keys, $this->human());
        self::assertContains('accountFailures15m', $before->reasons);
        self::assertSame(RiskLevel::Captcha, $before->level);

        $risk->recordOutcome('login', $keys, RiskOutcome::Success, $this->human());
        $after = $risk->assess('login', $keys, $this->human());
        self::assertNotContains('accountFailures15m', $after->reasons);
        self::assertLessThan($before->score, $after->score);
        self::assertNotContains('newDevice', $after->reasons);
        // The device is now trusted for the account: another one is a little more suspicious.
        $other = $risk->assess('login', $keys, $this->human('new-phone'));
        self::assertContains('newDevice', $other->reasons);
    }

    public function testRespellingTheAccountCannotDodgeTheCounters(): void
    {
        $risk = $this->risk();
        foreach (['Bob', ' bob ', "\u{FF42}\u{FF4F}\u{FF42}"] as $spelling) {
            $risk->recordOutcome('login', new RiskKeys('203.0.113.20', $spelling), RiskOutcome::Failure);
        }
        self::assertSame(3, $risk->failuresSince(new RiskKeys('198.51.100.1', 'BOB'), null, $this->now - 60_000));
    }

    public function testFailuresAgeOutOfTheWindows(): void
    {
        $risk = $this->risk();
        $keys = new RiskKeys('198.51.100.5', 'alice');
        $risk->recordOutcome('login', $keys, RiskOutcome::Failure);
        $risk->recordOutcome('login', $keys, RiskOutcome::Failure);
        $this->now += 16 * 60_000;
        $assessment = $risk->assess('login', $keys, $this->human());
        self::assertContains('accountFailures24h', $assessment->reasons);
        self::assertNotContains('accountFailures15m', $assessment->reasons);
    }

    public function testPrefixFailuresCountAcrossAddressesOfOneNetwork(): void
    {
        $risk = $this->risk();
        for ($i = 1; $i <= 4; ++$i) {
            $risk->recordOutcome('login', new RiskKeys('198.51.100.' . $i), RiskOutcome::Failure);
        }
        $assessment = $risk->assess('login', new RiskKeys('198.51.100.200'), $this->human());
        self::assertContains('ipPrefixFailures15m', $assessment->reasons);
        self::assertNotContains('ipFailures15m', $assessment->reasons);
    }

    public function testEnumerationOfSubjectsFromOneAddress(): void
    {
        $risk = $this->risk();
        $last = null;
        foreach (['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7'] as $subject) {
            $last = $risk->assess('login', new RiskKeys('203.0.113.99', null, $subject), $this->human());
        }
        self::assertNotNull($last);
        self::assertContains('distinctSubjectsPerIp', $last->reasons);
    }

    public function testAttackModeSwitchesOnAcrossTheDeploymentAndOffAgain(): void
    {
        $risk = $this->risk(['attackMode' => ['failuresThreshold' => 3, 'windowMinutes' => 5, 'scoreBoost' => 30]]);
        self::assertFalse($risk->assess('login', new RiskKeys('198.51.100.77'), $this->human())->underAttack);
        for ($i = 0; $i < 3; ++$i) {
            $risk->recordOutcome('login', new RiskKeys('198.51.100.' . (80 + $i)), RiskOutcome::Failure);
        }
        self::assertTrue($risk->isUnderAttack());
        $assessment = $risk->assess('login', new RiskKeys('203.0.113.50'), $this->human());
        self::assertTrue($assessment->underAttack);
        self::assertContains('attackMode', $assessment->reasons);
        $this->now += 6 * 60_000;
        self::assertFalse($risk->isUnderAttack());
    }

    public function testACorruptedClusterCounterDoesNotDisableAttackMode(): void
    {
        $risk = $this->risk(['attackMode' => ['failuresThreshold' => 3, 'windowMinutes' => 3, 'scoreBoost' => 30]]);
        $minute = intdiv($this->now, 60_000);
        $this->store->set('risk:cluster:' . $minute, '3', 600);
        $this->store->set('risk:cluster:' . ($minute - 1), 'not-a-number', 600);
        self::assertTrue($risk->isUnderAttack());
        self::assertTrue($risk->assess('login', new RiskKeys('198.51.100.9'), $this->human())->underAttack);
        self::assertNotSame([], $this->errors);
    }

    public function testStoreOutageDegradesInsteadOfThrowing(): void
    {
        $risk = $this->risk();
        $this->store->down = true;
        $assessment = $risk->assess('login', new RiskKeys('203.0.113.7', 'bob'), $this->human());
        self::assertTrue($assessment->degraded);
        self::assertSame(30, $assessment->score);
        self::assertSame(RiskLevel::Pow, $assessment->level);
        self::assertCount(1, $this->errors);
        self::assertInstanceOf(StoreException::class, $this->errors[0]);

        $risk->recordOutcome('login', new RiskKeys('203.0.113.7', 'bob'), RiskOutcome::Failure);
        self::assertCount(2, $this->errors);
        self::assertFalse($risk->isUnderAttack());
        $this->expectException(StoreException::class);
        $risk->failuresSince(new RiskKeys('203.0.113.7'), null, 0);
    }

    public function testStoreKeysMatchTheNodeLayout(): void
    {
        $risk = $this->risk();
        $risk->recordOutcome('login', new RiskKeys('203.0.113.7', 'Bob'), RiskOutcome::Failure, $this->human());
        $keys = array_map(static fn(array $call): mixed => $call[1], $this->store->calls);
        self::assertSame([
            'risk:fail:acct:' . KeyHash::of('bob'),
            'risk:fail:ip:' . KeyHash::of('203.0.113.7'),
            'risk:fail:prefix:' . KeyHash::of('203.0.113.0/24'),
            'risk:fail:dev:' . KeyHash::of('dev-1'),
            'risk:cluster:' . (int) floor($this->now / 60_000),
        ], $keys);
    }

    public function testInvalidConfigIsRejectedAtConstruction(): void
    {
        $this->expectException(\TejaratShayan\Kelid\Exception\ConfigException::class);
        $this->risk(['thresholds' => ['pow' => 70]]);
    }

    public function testRespellingKeysCanonicalFormMirrorsJsNormalisation(): void
    {
        self::assertSame('bob', (new RiskKeys('x', "\u{00A0}BOB\u{FEFF}"))->canonical()->account);
        self::assertSame('bob', (new RiskKeys('x', "\u{FF22}\u{FF2F}\u{FF22}"))->canonical()->account);
        self::assertNull((new RiskKeys('x'))->canonical()->subject);
        self::assertSame('', (new RiskKeys('x', '   '))->canonical()->account);
    }
}
