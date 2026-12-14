<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Risk;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Risk\RiskConfig;
use TejaratShayan\Kelid\Risk\RiskFactors;
use TejaratShayan\Kelid\Risk\RiskScore;

final class RiskConfigTest extends TestCase
{
    public function testMergesOverridesOverDocumentedDefaults(): void
    {
        $config = RiskConfig::resolve(['thresholds' => ['block' => 120], 'factors' => ['ipFailures15m' => ['cap' => 10]]]);
        self::assertSame([30, 60, 120], [$config->thresholds->pow, $config->thresholds->captcha, $config->thresholds->block]);
        self::assertSame(4, $config->factors->ipFailures15m->perUnit);
        self::assertSame(10, $config->factors->ipFailures15m->cap);
        self::assertEquals(RiskConfig::default(), RiskConfig::resolve());
        self::assertEquals(RiskConfig::default(), RiskConfig::resolve(RiskConfig::default()->toArray()));
    }

    public function testDefaultsAreTheDocumentedOnes(): void
    {
        $c = RiskConfig::default();
        self::assertSame(800, $c->minFillTimeMs);
        self::assertSame(60, $c->signals->webdriver);
        self::assertSame(300, $c->attackMode->failuresThreshold);
        self::assertSame(45, $c->checkbox->threshold);
        self::assertSame(array_keys($c->factors->all()), RiskFactors::NAMES);
    }

    /**
     * @return iterable<string, array{array<array-key, mixed>, string}>
     */
    public static function invalid(): iterable
    {
        yield 'thresholds order' => [['thresholds' => ['pow' => 70]], 'risk thresholds must satisfy 1 <= pow < captcha < block'];
        yield 'pow below one' => [['thresholds' => ['pow' => 0]], 'risk thresholds must satisfy 1 <= pow < captcha < block'];
        yield 'negative' => [['signals' => ['webdriver' => -1]], 'risk config risk.signals.webdriver must be a finite number >= 0'];
        yield 'string' => [['signals' => ['webdriver' => '5']], 'risk config risk.signals.webdriver must be a finite number >= 0'];
        yield 'null' => [['signals' => ['webdriver' => null]], 'risk config risk.signals.webdriver must be a finite number >= 0'];
        yield 'bool' => [['signals' => ['webdriver' => true]], 'risk config risk.signals.webdriver must be a finite number >= 0'];
        yield 'infinite' => [['factors' => ['ipFailures15m' => ['cap' => INF]]], 'risk config risk.factors.ipFailures15m.cap must be a finite number >= 0'];
        yield 'nan' => [['factors' => ['ipFailures15m' => ['cap' => NAN]]], 'risk config risk.factors.ipFailures15m.cap must be a finite number >= 0'];
        yield 'not an object' => [['factors' => 3], 'risk config risk.factors must be an object'];
        yield 'null object' => [['factors' => null], 'risk config risk.factors must be an object'];
        yield 'unknown top key' => [['nonsense' => 1], 'unknown risk config key risk.nonsense'];
        yield 'unknown nested key' => [['factors' => ['nope' => ['cap' => 1]]], 'unknown risk config key risk.factors.nope'];
        yield 'window too small' => [['attackMode' => ['windowMinutes' => 0]], 'risk attackMode.windowMinutes must be between 1 and 30'];
        yield 'window too large' => [['attackMode' => ['windowMinutes' => 31]], 'risk attackMode.windowMinutes must be between 1 and 30'];
        yield 'tracked entries' => [['maxTrackedEntries' => 9], 'risk maxTrackedEntries must be at least 10'];
    }

    /**
     * @param array<array-key, mixed> $overrides
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('invalid')]
    public function testRejectsInvalidOverrides(array $overrides, string $message): void
    {
        try {
            RiskConfig::resolve($overrides);
            self::fail('expected ConfigException');
        } catch (ConfigException $e) {
            self::assertSame($message, $e->getMessage());
            self::assertSame('config', $e->reason);
        }
    }

    public function testAutomationUserAgentPattern(): void
    {
        foreach (['curl/8.4', 'HeadlessChrome/1', 'python-requests/2', 'okhttp/3.1', 'Go-http-client/1.1', 'WGET/1.2'] as $ua) {
            self::assertSame(1, preg_match(RiskScore::AUTOMATION_UA, $ua), $ua);
        }
        foreach (['Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537.36', 'okhttp/4.9', 'Googlebot/2.1'] as $ua) {
            self::assertSame(0, preg_match(RiskScore::AUTOMATION_UA, $ua), $ua);
        }
    }
}
