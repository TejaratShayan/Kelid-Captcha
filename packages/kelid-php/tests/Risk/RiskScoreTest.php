<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Risk;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\RiskConfig;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Risk\RiskScore;
use TejaratShayan\Kelid\Risk\RiskSnapshot;

final class RiskScoreTest extends TestCase
{
    private const BROWSER = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120 Safari/537.36';

    public function testPureFunctionWithCappedFactors(): void
    {
        $config = RiskConfig::default();
        $snapshot = new RiskSnapshot(accountFailures15m: 1000);
        $signals = new ClientSignals(jsOk: true);
        $a = RiskScore::score($snapshot, $signals, self::BROWSER, $config);
        self::assertEquals($a, RiskScore::score($snapshot, $signals, self::BROWSER, $config));
        self::assertSame(60, $a->score);
        self::assertSame(RiskLevel::Captcha, $a->level);
        self::assertSame(['accountFailures15m'], $a->reasons);
        self::assertSame(90, RiskScore::score($snapshot, $signals, self::BROWSER, $config, degraded: true)->score);
    }

    public function testDefaultsGiveTheDocumentedLadder(): void
    {
        $config = RiskConfig::default();
        $signals = new ClientSignals('d', jsOk: true);
        $level = static fn(int $failures): RiskLevel => RiskScore::score(
            new RiskSnapshot($failures, $failures, $failures, $failures, $failures, $failures, 0, 0, 0, 0, true, true),
            $signals,
            self::BROWSER,
            $config,
        )->level;
        self::assertSame(RiskLevel::Allow, RiskScore::score(RiskScore::emptySnapshot(), $signals, self::BROWSER, $config)->level);
        // Known device, one account: 1st failure allowed, 2nd needs proof of work, 3rd and 4th a puzzle.
        self::assertSame(RiskLevel::Allow, $level(1));
        self::assertSame(RiskLevel::Pow, $level(2));
        self::assertSame(RiskLevel::Captcha, $level(3));
        self::assertSame(RiskLevel::Block, $level(5));
    }

    public function testSignalsAndDistinctSubjects(): void
    {
        $config = RiskConfig::default();
        $bot = RiskScore::score(RiskScore::emptySnapshot(), null, null, $config);
        self::assertSame(['missingJs', 'automationUserAgent'], $bot->reasons);
        self::assertSame(70, $bot->score);
        $enumeration = RiskScore::score(new RiskSnapshot(distinctSubjectsPerIp: 1, distinctSubjectsPerDevice: 3), new ClientSignals(jsOk: true), self::BROWSER, $config);
        self::assertSame(['distinctSubjectsPerDevice'], $enumeration->reasons);
        self::assertSame(8, $enumeration->score);
        $fast = RiskScore::score(RiskScore::emptySnapshot(), new ClientSignals(fillTimeMs: 100, jsOk: true, webdriver: true, untrusted: true, tampered: true), self::BROWSER, $config);
        self::assertSame(['fastFill', 'webdriver', 'untrusted', 'tampered'], $fast->reasons);
    }

    public function testAttackModeAndNewDevice(): void
    {
        $config = RiskConfig::default();
        $snapshot = new RiskSnapshot(clusterFailures: 300, accountHasDevices: true, deviceKnown: false);
        $r = RiskScore::score($snapshot, new ClientSignals('x', jsOk: true), self::BROWSER, $config);
        self::assertTrue($r->underAttack);
        self::assertSame(['newDevice', 'attackMode'], $r->reasons);
        self::assertSame(45, $r->score);
        $none = RiskScore::score($snapshot, new ClientSignals(jsOk: true), self::BROWSER, $config);
        self::assertSame(['noDevice', 'attackMode'], $none->reasons);
    }

    public function testLevelBoundaries(): void
    {
        $c = RiskConfig::default();
        self::assertSame(RiskLevel::Allow, RiskScore::levelFor(29, $c));
        self::assertSame(RiskLevel::Pow, RiskScore::levelFor(30, $c));
        self::assertSame(RiskLevel::Captcha, RiskScore::levelFor(60, $c));
        self::assertSame(RiskLevel::Block, RiskScore::levelFor(90, $c));
    }
}
