<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Risk;

use PHPUnit\Framework\Attributes\CoversNothing;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\KelidProof;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Clearance\Clearance;
use TejaratShayan\Kelid\Clearance\ClearanceScope;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Http\IpPrefix;
use TejaratShayan\Kelid\RateLimit\RateLimiter;
use TejaratShayan\Kelid\RateLimit\RateLimitResult;
use TejaratShayan\Kelid\RateLimit\RateLimitRule;
use TejaratShayan\Kelid\RateLimit\RequestKeys;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\Risk;
use TejaratShayan\Kelid\Risk\RiskAssessment;
use TejaratShayan\Kelid\Risk\RiskConfig;
use TejaratShayan\Kelid\Risk\RiskContext;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Risk\RiskOutcome;
use TejaratShayan\Kelid\Risk\RiskScore;
use TejaratShayan\Kelid\Risk\RiskSnapshot;
use TejaratShayan\Kelid\Tests\Support\RecordingStore;
use Throwable;

/**
 * Golden vectors made by the Node reference (tools/vectors-risk.mjs): the real Node rate limiter,
 * risk engine and clearance ran over scripted and seeded-random sequences on a memory store with
 * a fixed clock. The PHP port replays the same inputs and must give the same decisions, scores,
 * reasons and retry-after, and issue the very same store calls (keys, windows, TTLs), which is
 * what lets a Node and a PHP instance share one Redis.
 */
#[CoversNothing]
final class RiskVectorsTest extends TestCase
{
    /** @var array<string, mixed> */
    private static array $data = [];

    private int $now = 0;

    public static function setUpBeforeClass(): void
    {
        $json = file_get_contents(__DIR__ . '/../Fixtures/risk-vectors.json');
        self::assertNotFalse($json);
        /** @var array<string, mixed> $data */
        $data = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
        self::$data = $data;
    }

    public function testIpPrefix(): void
    {
        $cases = $this->list('ipPrefix');
        self::assertGreaterThanOrEqual(300, \count($cases));
        foreach ($cases as $case) {
            self::assertSame($case['expect'], IpPrefix::of($case['input']), 'ipPrefix(' . json_encode($case['input']) . ')');
        }
    }

    public function testDimensionKeys(): void
    {
        foreach ($this->list('dimensionKeys') as $case) {
            $keys = new RequestKeys($case['keys']['ip'] ?? null, $case['keys']['device'] ?? null, $case['keys']['account'] ?? null);
            self::assertSame($case['expect'], $keys->dimensionKeys());
        }
    }

    public function testRiskConfigResolution(): void
    {
        foreach ($this->list('riskConfig') as $index => $case) {
            $expect = $case['expect'];
            try {
                $config = RiskConfig::resolve($case['overrides']);
            } catch (ConfigException $error) {
                self::assertArrayHasKey('error', $expect, "case {$index}: Node accepted, PHP threw: " . $error->getMessage());
                self::assertSame($expect['error'], $error->getMessage(), "case {$index}");
                self::assertSame($expect['code'], $error->reason);
                continue;
            }
            self::assertArrayHasKey('config', $expect, "case {$index}: Node threw '" . ($expect['error'] ?? '') . "', PHP accepted");
            self::assertEquals($expect['config'], $config->toArray(), "case {$index}");
        }
    }

    public function testLevelFor(): void
    {
        foreach ($this->list('levelFor') as $case) {
            self::assertSame($case['expect'], RiskScore::levelFor($case['score'], RiskConfig::resolve($case['overrides']))->value, json_encode($case));
        }
    }

    public function testScoring(): void
    {
        foreach ($this->list('score') as $index => $case) {
            $result = RiskScore::score(
                new RiskSnapshot(...$case['snapshot']),
                $this->signals($case['signals']),
                $case['userAgent'],
                RiskConfig::resolve($case['overrides']),
                $case['degraded'],
            );
            self::assertSame($case['expect'], $this->assessment($result), "score case {$index}");
        }
    }

    public function testRateLimitScenarios(): void
    {
        $steps = 0;
        foreach ($this->list('rateLimit') as $scenarioIndex => $scenario) {
            $store = new RecordingStore(fn(): int => $this->now);
            $this->now = (int) self::$data['t0'];
            $errors = 0;
            $rules = [];
            foreach ($scenario['rules'] as $name => [$limit, $window]) {
                $rules[$name] = new RateLimitRule($limit, $window);
            }
            $limiter = new RateLimiter($store, $rules, $scenario['onStoreError'], fn(): int => $this->now, function () use (&$errors): void {
                ++$errors;
            });
            foreach ($scenario['steps'] as $stepIndex => $step) {
                ++$steps;
                $where = "rate scenario {$scenarioIndex} step {$stepIndex} ({$step['op']})";
                switch ($step['op']) {
                    case 'advance':
                        $this->now += $step['ms'];
                        break;
                    case 'storeDown':
                        $store->down = $step['down'];
                        break;
                    case 'consume':
                        $this->assertRate($step, $limiter->consume($step['rule'], $step['key']), $store, $errors, $where);
                        break;
                    case 'consumeAll':
                        $this->assertRate($step, $limiter->consumeAll($step['pairs']), $store, $errors, $where);
                        break;
                    default:
                        self::fail("unknown op {$step['op']}");
                }
            }
        }
        self::assertGreaterThan(100, $steps);
    }

    public function testRiskScenarios(): void
    {
        $steps = 0;
        foreach ($this->list('risk') as $scenarioIndex => $scenario) {
            $store = new RecordingStore(fn(): int => $this->now);
            $this->now = (int) self::$data['t0'];
            $errors = 0;
            $risk = new Risk($store, $scenario['config'], fn(): int => $this->now, function () use (&$errors): void {
                ++$errors;
            });
            foreach ($scenario['steps'] as $stepIndex => $step) {
                ++$steps;
                $this->replayRisk($risk, $store, $errors, $step, "risk scenario {$scenarioIndex} step {$stepIndex} ({$step['op']})");
            }
        }
        self::assertGreaterThan(300, $steps);
    }

    public function testClearanceScenarios(): void
    {
        $steps = 0;
        foreach ($this->list('clearance') as $scenarioIndex => $scenario) {
            $store = new RecordingStore(fn(): int => $this->now);
            $this->now = (int) self::$data['t0'];
            $errors = 0;
            $onError = function () use (&$errors): void {
                ++$errors;
            };
            $clock = fn(): int => $this->now;
            $risk = $scenario['risk'] ? new Risk($store, [], $clock, $onError) : null;
            /** @var array<string, string>|null $familyMap */
            $familyMap = $scenario['family'];
            $family = $familyMap === null ? null : static fn(string $action): string => $familyMap[$action] ?? $action;
            $options = $scenario['options'];
            $clearance = new Clearance(
                $store,
                $risk,
                $options['ttlSeconds'] ?? 1800,
                $options['costlyBudget'] ?? 3,
                $family,
                $options['maxNewFailures'] ?? 2,
                $options['scoreMargin'] ?? 25,
                $clock,
                $onError,
            );
            foreach ($scenario['steps'] as $stepIndex => $step) {
                ++$steps;
                $where = "clearance scenario {$scenarioIndex} step {$stepIndex} ({$step['op']})";
                switch ($step['op']) {
                    case 'advance':
                        $this->now += $step['ms'];
                        break;
                    case 'storeDown':
                        $store->down = $step['down'];
                        break;
                    case 'grant':
                        $proof = new KelidProof(
                            $step['proof']['action'],
                            Level::from($step['proof']['level']),
                            PuzzleType::Slider,
                            null,
                            $this->now,
                            $step['proof']['accessible'],
                            null,
                        );
                        $granted = $clearance->grant($proof, $this->scope($step['scope']), $this->riskAssessment($step['assessment']), $this->number($step['cost']));
                        self::assertSame($step['expect'], $granted, $where);
                        $this->assertLog($step, $store, $errors, $where);
                        break;
                    case 'check':
                        $ok = $clearance->check($this->scope($step['scope']), $this->riskAssessment($step['assessment']), $this->number($step['cost']));
                        self::assertSame($step['expect'], $ok, $where);
                        $this->assertLog($step, $store, $errors, $where);
                        break;
                    case 'revoke':
                        $clearance->revoke($this->scope($step['scope']));
                        $this->assertLog($step, $store, $errors, $where);
                        break;
                    case 'record':
                        self::assertNotNull($risk);
                        $this->replayRisk($risk, $store, $errors, $step, $where);
                        break;
                    default:
                        self::fail("unknown op {$step['op']}");
                }
            }
        }
        self::assertGreaterThan(300, $steps);
    }

    /**
     * @param array<string, mixed> $step
     */
    private function replayRisk(Risk $risk, RecordingStore $store, int &$errors, array $step, string $where): void
    {
        switch ($step['op']) {
            case 'advance':
                $this->now += $step['ms'];
                return;
            case 'storeDown':
                $store->down = $step['down'];
                return;
            case 'assess':
                $result = $risk->assess($step['action'], $this->keys($step['keys']), $this->context($step['context']));
                self::assertSame($step['expect'], $this->assessment($result), $where);
                break;
            case 'record':
                $risk->recordOutcome($step['action'], $this->keys($step['keys']), RiskOutcome::from($step['outcome']), $this->context($step['context']));
                break;
            case 'failuresSince':
                try {
                    $value = $risk->failuresSince($this->keys($step['keys']), $this->context($step['context']), $step['since']);
                    self::assertSame(['value' => $value], $step['expect'], $where);
                } catch (Throwable $error) {
                    self::assertSame(['throws' => true], $step['expect'], $where . ': ' . $error->getMessage());
                }
                break;
            case 'underAttack':
                self::assertSame($step['expect'], $risk->isUnderAttack(), $where);
                break;
            default:
                self::fail("unknown op {$step['op']}");
        }
        $this->assertLog($step, $store, $errors, $where);
    }

    /**
     * @param array<string, mixed> $step
     */
    private function assertRate(array $step, RateLimitResult $result, RecordingStore $store, int &$errors, string $where): void
    {
        $expect = $step['expect'];
        self::assertSame($expect['allowed'], $result->allowed, $where);
        self::assertSame($expect['retryAfterSeconds'], $result->retryAfterSeconds, $where);
        self::assertEquals($this->number($expect['remaining']), $result->remaining, $where);
        self::assertSame($expect['rule'], $result->rule, $where);
        $this->assertLog($step, $store, $errors, $where);
    }

    /**
     * The store calls (outside an outage) and the number of reported store errors must match Node.
     *
     * @param array<string, mixed> $step
     */
    private function assertLog(array $step, RecordingStore $store, int &$errors, string $where): void
    {
        self::assertEquals($step['calls'], $store->takeCalls(), $where . ': store calls');
        self::assertSame($step['errors'], $errors, $where . ': reported errors');
        $errors = 0;
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function list(string $key): array
    {
        /** @var list<array<string, mixed>> $list */
        $list = self::$data[$key];

        return $list;
    }

    private function number(mixed $value): int|float
    {
        if ($value === 'NaN') {
            return NAN;
        }
        if ($value === 'Infinity') {
            return INF;
        }
        if ($value === '-Infinity') {
            return -INF;
        }
        self::assertTrue(\is_int($value) || \is_float($value), 'number expected');

        return $value;
    }

    /**
     * @param array<string, mixed>|null $signals
     */
    private function signals(?array $signals): ?ClientSignals
    {
        if ($signals === null) {
            return null;
        }

        return new ClientSignals(
            $signals['deviceId'] ?? null,
            isset($signals['fillTimeMs']) ? $this->number($signals['fillTimeMs']) : null,
            $signals['webdriver'] ?? null,
            $signals['untrusted'] ?? null,
            $signals['tampered'] ?? null,
            $signals['hidden'] ?? null,
            $signals['jsOk'] ?? null,
        );
    }

    /**
     * @param array<string, mixed> $context
     */
    private function context(array $context): RiskContext
    {
        return new RiskContext($this->signals($context['signals'] ?? null), $context['userAgent'] ?? null);
    }

    /**
     * @param array<string, mixed> $keys
     */
    private function keys(array $keys): RiskKeys
    {
        return new RiskKeys($keys['ip'], $keys['account'] ?? null, $keys['subject'] ?? null);
    }

    /**
     * @param array<string, mixed> $scope
     */
    private function scope(array $scope): ClearanceScope
    {
        return new ClearanceScope($scope['action'], $scope['ip'], $scope['deviceId'] ?? null, $scope['subject'] ?? null, $scope['account'] ?? null);
    }

    /**
     * @param array<string, mixed> $a
     */
    private function riskAssessment(array $a): RiskAssessment
    {
        return new RiskAssessment($a['score'], RiskLevel::Allow, $a['reasons'], $a['underAttack'], $a['degraded']);
    }

    /**
     * @return array{score: int, level: string, reasons: list<string>, underAttack: bool, degraded: bool}
     */
    private function assessment(RiskAssessment $result): array
    {
        return [
            'score' => $result->score,
            'level' => $result->level->value,
            'reasons' => $result->reasons,
            'underAttack' => $result->underAttack,
            'degraded' => $result->degraded,
        ];
    }
}
