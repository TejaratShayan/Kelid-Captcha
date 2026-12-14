<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Gate;

use Closure;
use PHPUnit\Framework\Attributes\CoversNothing;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\JsonCodec;
use TejaratShayan\Kelid\Challenge\KelidProof;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Clearance\Clearance;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Exception\KelidException;
use TejaratShayan\Kelid\Gate\ChallengeLimits;
use TejaratShayan\Kelid\Gate\Gate;
use TejaratShayan\Kelid\Gate\GateChallengeRequest;
use TejaratShayan\Kelid\Gate\GateException;
use TejaratShayan\Kelid\Gate\GateRequest;
use TejaratShayan\Kelid\Gate\NoSolution;
use TejaratShayan\Kelid\Gate\OutOfBandRequest;
use TejaratShayan\Kelid\Http\BodyDecoder;
use TejaratShayan\Kelid\Http\ChallengeEndpoint;
use TejaratShayan\Kelid\Http\ClientIp;
use TejaratShayan\Kelid\Http\HttpOptions;
use TejaratShayan\Kelid\Http\RequestInfo;
use TejaratShayan\Kelid\Http\SignalsParser;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\RateLimit\RateLimitRule;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\Risk;
use TejaratShayan\Kelid\Risk\RiskContext;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Risk\RiskOutcome;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;
use TejaratShayan\Kelid\Tests\Support\MulberryRandom;
use TejaratShayan\Kelid\Tests\Support\RecordingStore;
use Throwable;

/**
 * Golden vectors made by the Node reference (tools/vectors-gate.mjs): the real Node gate ran over
 * scripted and seeded-random sequences (every risk level, escalations, out-of-band passes,
 * challenge issuance limits, accessible limits, the costly budget, store outages, errors) on a
 * memory store with a fixed clock, a fake puzzle source and a seeded random source. The PHP port
 * replays the same inputs and must answer the same (status, code, body, headers) and issue the
 * very same store calls (keys, windows, TTLs, stored challenge JSON), which is what lets a Node and
 * a PHP instance share one Redis.
 */
#[CoversNothing]
final class GateVectorsTest extends TestCase
{
    /** @var array<string, mixed> */
    private static array $data = [];

    private int $now = 0;

    public static function setUpBeforeClass(): void
    {
        $json = file_get_contents(__DIR__ . '/../Fixtures/gate-vectors.json');
        self::assertNotFalse($json);
        /** @var array<string, mixed> $data */
        $data = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
        self::$data = $data;
    }

    public function testScenarios(): void
    {
        $steps = 0;
        foreach ($this->list('scenarios') as $index => $scenario) {
            $steps += $this->replay($index, $scenario);
        }
        self::assertGreaterThan(1000, $steps);
    }

    public function testHttpChallengeEndpoint(): void
    {
        $steps = 0;
        foreach ($this->list('http') as $caseIndex => $case) {
            /** @var array<string, mixed> $cfg */
            $cfg = $case['cfg'];
            $errors = 0;
            $store = new RecordingStore(fn(): int => $this->now);
            $this->now = (int) self::$data['t0'];
            [$gate, $kelid, $random] = $this->build($cfg, $store, function () use (&$errors): void {
                ++$errors;
            });
            /** @var array<string, mixed> $optionData */
            $optionData = $case['options'];
            /** @var list<string>|null $actions */
            $actions = $optionData['actions'] ?? null;
            $source = str_starts_with((string) $case['kind'], 'kelid') ? $kelid : $gate;
            $endpoint = new ChallengeEndpoint($source, new HttpOptions(actions: $actions));
            /** @var list<array<string, mixed>> $caseSteps */
            $caseSteps = $case['steps'];
            foreach ($caseSteps as $stepIndex => $step) {
                ++$steps;
                $where = "http case {$caseIndex} ({$case['kind']}) step {$stepIndex}";
                /** @var array<string, mixed> $info */
                $info = $step['info'];
                $raw = $step['bodyUndefined'] === true ? null : (string) $step['rawJson'];
                $body = $raw === null ? null : BodyDecoder::decode($raw, 1 << 20);
                $result = $endpoint->handle($body, new RequestInfo((string) $info['ip'], isset($info['userAgent']) ? (string) $info['userAgent'] : null));
                /** @var array<string, mixed> $expect */
                $expect = $step['expect'];
                self::assertSame($expect['status'], $result->status, $where);
                self::assertSame($expect['headers'], $result->headers, $where);
                self::assertSame(JsonCodec::encode($expect['body']), JsonCodec::encode($result->body), $where);
                self::assertEquals($step['calls'], $store->takeCalls(), $where . ': store calls');
                self::assertSame($step['errors'], $errors, $where . ': reported errors');
                $errors = 0;
                $this->now += (int) $step['advance'];
                if ($step['reseed'] !== null) {
                    $random->reseed((int) $step['reseed']);
                }
            }
        }
        self::assertGreaterThan(200, $steps);
    }

    public function testSignalsParser(): void
    {
        foreach ($this->list('signals') as $index => $case) {
            $parsed = SignalsParser::parse($this->unwire($case['raw']));
            $actual = $parsed === null ? null : array_filter([
                'deviceId' => $parsed->deviceId, 'fillTimeMs' => $parsed->fillTimeMs, 'webdriver' => $parsed->webdriver,
                'untrusted' => $parsed->untrusted, 'tampered' => $parsed->tampered, 'hidden' => $parsed->hidden, 'jsOk' => $parsed->jsOk,
            ], static fn(mixed $value): bool => $value !== null);
            self::assertEquals($case['expect'], $actual, "signals case {$index}");
        }
    }

    public function testClientIp(): void
    {
        foreach ($this->list('clientIp') as $index => $case) {
            /** @var array<string, mixed> $headers */
            $headers = $case['headers'];
            /** @var list<string>|string|null $forwarded */
            $forwarded = $headers['x-forwarded-for'] ?? null;
            $remote = $case['remoteAddr'];
            self::assertSame(
                $case['expect'],
                ClientIp::resolve($forwarded, is_string($remote) ? $remote : null, $case['trustProxy'] === true),
                "clientIp case {$index}",
            );
        }
    }

    /**
     * @param array<string, mixed> $scenario
     */
    private function replay(int|string $index, array $scenario): int
    {
        /** @var array<string, mixed> $cfg */
        $cfg = $scenario['cfg'];
        $this->now = (int) self::$data['t0'];
        $store = new RecordingStore(fn(): int => $this->now);
        $errors = 0;
        $onError = function () use (&$errors): void {
            ++$errors;
        };
        $name = "scenario {$index} ({$scenario['name']})";
        try {
            [$gate, , $random] = $this->build($cfg, $store, $onError);
        } catch (ConfigException $error) {
            self::assertNotNull($scenario['constructError'], "{$name}: Node accepted the config, PHP threw: " . $error->getMessage());
            /** @var array<string, mixed> $expected */
            $expected = $scenario['constructError'];
            self::assertSame($expected['message'], $error->getMessage(), $name);

            return 0;
        }
        self::assertNull($scenario['constructError'], "{$name}: Node threw, PHP accepted the config");

        /** @var list<array<string, mixed>> $steps */
        $steps = $scenario['steps'];
        foreach ($steps as $stepIndex => $step) {
            $where = "{$name} step {$stepIndex} ({$step['op']})";
            switch ($step['op']) {
                case 'advance':
                    $this->now += (int) $step['ms'];
                    continue 2;
                case 'storeDown':
                    $store->down = $step['down'] === true;
                    continue 2;
                case 'enforce':
                    $actual = $this->attempt(fn(): array => $this->enforced($gate, $this->request($step['request'])));
                    break;
                case 'recordOutcome':
                    $actual = $this->attempt(function () use ($gate, $step): array {
                        $gate->recordOutcome($this->request($step['request']), RiskOutcome::from((string) $step['outcome']));

                        return [];
                    });
                    break;
                case 'challenge':
                    $actual = $this->attempt(fn(): array => ['challenge' => $gate->challenge($this->challengeRequest($step['request']))->toArray()]);
                    break;
                case 'passOutOfBand':
                    $actual = $this->attempt(fn(): array => ['proof' => $this->proof($gate->passOutOfBand($this->oobRequest($step['request'])))]);
                    break;
                case 'failuresSince':
                    $actual = $this->attempt(function () use ($gate, $step): array {
                        /** @var array<string, mixed> $keys */
                        $keys = $step['keys'];

                        return ['count' => $gate->risk->failuresSince(
                            $this->keys($keys),
                            new RiskContext($this->signals($step['signals'])),
                            0,
                        )];
                    });
                    break;
                default:
                    self::fail("unknown op {$step['op']}");
            }
            $this->assertOutcome($step['expect'], $actual, $where);
            self::assertEquals($step['calls'], $store->takeCalls(), $where . ': store calls');
            self::assertSame($step['errors'], $errors, $where . ': reported errors');
            $errors = 0;
            if (isset($step['reseed'])) {
                $random->reseed((int) $step['reseed']);
            }
        }

        return count($steps);
    }

    /**
     * @param array<string, mixed> $cfg
     * @param Closure(Throwable): void $onError
     *
     * @return array{Gate, Kelid, MulberryRandom}
     */
    private function build(array $cfg, RecordingStore $store, Closure $onError): array
    {
        $clock = fn(): int => $this->now;
        $pow = $cfg['pow'] ?? 300;
        $random = new MulberryRandom((int) $cfg['seed']);
        $kelid = new Kelid(new KelidOptions(
            secret: 'test-secret-of-sufficient-length-000',
            store: $store,
            ttlSeconds: isset($cfg['ttlSeconds']) ? (int) $cfg['ttlSeconds'] : 120,
            accessible: ($cfg['accessible'] ?? false) === true,
            powDifficulty: $pow === false ? false : (int) $pow,
            checkbox: ($cfg['checkbox'] ?? false) === true,
            clock: $clock,
            random: $random,
            puzzleSource: static fn(PuzzleType $type): GeneratedPuzzle => KnownPuzzles::source($type),
        ));
        /** @var array<string, mixed> $riskConfig */
        $riskConfig = $cfg['risk'] ?? [];
        $risk = new Risk($store, $riskConfig, $clock, $onError);
        $clearance = ($cfg['clearance'] ?? true) === false
            ? null
            : new Clearance($store, $risk, costlyBudget: (int) ($cfg['budget'] ?? 3), clock: $clock);
        $limits = null;
        if (array_key_exists('challengeLimits', $cfg)) {
            $given = $cfg['challengeLimits'];
            if ($given === false) {
                $limits = false;
            } else {
                /** @var array<string, array{limit: int, windowSeconds: int}> $given */
                $rule = static fn(string $key): ?RateLimitRule => isset($given[$key]) ? new RateLimitRule($given[$key]['limit'], $given[$key]['windowSeconds']) : null;
                $limits = new ChallengeLimits($rule('perIp'), $rule('perIpPrefix'), $rule('perDevice'));
            }
        }

        return [new Gate($kelid, $risk, $store, $clearance, $limits, $clock, $onError), $kelid, $random];
    }

    /**
     * @param Closure(): array<string, mixed> $operation
     *
     * @return array<string, mixed>
     */
    private function attempt(Closure $operation): array
    {
        try {
            return ['ok' => true] + $operation();
        } catch (GateException $error) {
            return ['ok' => false, 'gate' => ['code' => $error->errorCode->value, 'status' => $error->status, 'body' => $error->body(), 'headers' => $error->headers()]];
        } catch (KelidException $error) {
            return ['ok' => false, 'kelid' => ['code' => $error->reason, 'message' => $error->getMessage()]];
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function enforced(Gate $gate, GateRequest $request): array
    {
        $result = $gate->enforce($request);

        return [
            'level' => $result->level->value,
            'cleared' => $result->cleared,
            'assessment' => [
                'score' => $result->assessment->score,
                'level' => $result->assessment->level->value,
                'reasons' => $result->assessment->reasons,
                'underAttack' => $result->assessment->underAttack,
                'degraded' => $result->assessment->degraded,
            ],
        ];
    }

    /**
     * @param array<string, mixed> $expected
     * @param array<string, mixed> $actual
     */
    private function assertOutcome(array $expected, array $actual, string $where): void
    {
        self::assertSame($expected['ok'], $actual['ok'], $where . ': ' . json_encode($actual['gate'] ?? $actual['kelid'] ?? null) . ' vs ' . json_encode($expected['gate'] ?? $expected['kelid'] ?? $expected['other'] ?? null));
        if ($expected['ok'] !== true) {
            self::assertArrayNotHasKey('other', $expected, $where);
            if (isset($expected['gate'])) {
                self::assertArrayHasKey('gate', $actual, $where);
                /** @var array<string, mixed> $gateExpected */
                $gateExpected = $expected['gate'];
                /** @var array<string, mixed> $gateActual */
                $gateActual = $actual['gate'];
                self::assertSame($gateExpected['code'], $gateActual['code'], $where);
                self::assertSame($gateExpected['status'], $gateActual['status'], $where);
                self::assertSame(JsonCodec::encode($gateExpected['body']), JsonCodec::encode($gateActual['body']), $where);
                self::assertSame($this->headersOf($gateExpected['headers']), $gateActual['headers'], $where);
            } else {
                self::assertEquals($expected['kelid'] ?? null, $actual['kelid'] ?? null, $where);
            }

            return;
        }
        foreach (['level', 'cleared', 'assessment', 'count', 'proof'] as $key) {
            if (array_key_exists($key, $expected)) {
                self::assertEquals($expected[$key], $actual[$key] ?? null, "{$where}: {$key}");
            }
        }
        if (array_key_exists('challenge', $expected)) {
            self::assertSame(JsonCodec::encode($expected['challenge']), JsonCodec::encode($actual['challenge'] ?? null), $where . ': challenge');
        }
    }

    /**
     * Node reports no headers as `{}`, which decodes to an empty array like PHP's `[]`.
     *
     * @return array<string, string>
     */
    private function headersOf(mixed $headers): array
    {
        /** @var array<string, string> $headers */
        return $headers;
    }

    /**
     * @param array<string, mixed> $data
     */
    private function request(array $data): GateRequest
    {
        /** @var array<string, mixed> $keys */
        $keys = $data['keys'];
        $cost = $data['cost'] === null ? 0 : $this->unwire($data['cost']);
        self::assertTrue(is_int($cost) || is_float($cost));

        return new GateRequest(
            action: (string) $data['action'],
            keys: $this->keys($keys),
            signals: $this->signals($data['signals']),
            userAgent: $data['userAgent'] === null ? null : (string) $data['userAgent'],
            solution: $data['hasSolution'] === true ? $this->unwire($data['solution']) : NoSolution::Absent,
            cost: $cost,
            minLevel: $data['minLevel'] === null ? null : Level::from((string) $data['minLevel']),
        );
    }

    /**
     * @param array<string, mixed> $keys
     */
    private function keys(array $keys): RiskKeys
    {
        return new RiskKeys((string) $keys['ip'], isset($keys['account']) ? (string) $keys['account'] : null, isset($keys['subject']) ? (string) $keys['subject'] : null);
    }

    private function signals(mixed $raw): ?ClientSignals
    {
        if ($raw === null) {
            return null;
        }
        self::assertIsArray($raw);
        $fill = isset($raw['fillTimeMs']) ? $this->unwire($raw['fillTimeMs']) : null;
        self::assertTrue($fill === null || is_int($fill) || is_float($fill));

        return new ClientSignals(
            isset($raw['deviceId']) ? (string) $raw['deviceId'] : null,
            $fill,
            isset($raw['webdriver']) ? (bool) $raw['webdriver'] : null,
            isset($raw['untrusted']) ? (bool) $raw['untrusted'] : null,
            isset($raw['tampered']) ? (bool) $raw['tampered'] : null,
            isset($raw['hidden']) ? (bool) $raw['hidden'] : null,
            isset($raw['jsOk']) ? (bool) $raw['jsOk'] : null,
        );
    }

    /**
     * @param array<string, mixed> $data
     */
    private function challengeRequest(array $data): GateChallengeRequest
    {
        return new GateChallengeRequest(
            action: (string) $data['action'],
            ip: (string) $data['ip'],
            deviceId: isset($data['deviceId']) ? (string) $data['deviceId'] : null,
            avoid: isset($data['avoid']) ? PuzzleType::from((string) $data['avoid']) : null,
            level: isset($data['level']) ? Level::from((string) $data['level']) : null,
            accessible: ($data['accessible'] ?? false) === true,
            userAgent: isset($data['userAgent']) ? (string) $data['userAgent'] : null,
        );
    }

    /**
     * @param array<string, mixed> $data
     */
    private function oobRequest(array $data): OutOfBandRequest
    {
        /** @var array<string, mixed> $keys */
        $keys = $data['keys'];

        return new OutOfBandRequest((string) $data['action'], (string) ($keys['ip'] ?? ''), (string) ($keys['account'] ?? ''), $this->signals($data['signals'] ?? null));
    }

    /**
     * @return array<string, mixed>
     */
    private function proof(KelidProof $proof): array
    {
        return [
            'action' => $proof->action, 'level' => $proof->level->value, 'type' => $proof->type?->value,
            'bindTo' => $proof->bindTo, 'verifiedAt' => $proof->verifiedAt, 'accessible' => $proof->accessible, 'input' => $proof->input,
        ];
    }

    /** Decodes the wire form of non-finite numbers (`{"$n": "NaN"}`) anywhere in a value. */
    private function unwire(mixed $value): mixed
    {
        if (!is_array($value)) {
            return $value;
        }
        if (count($value) === 1 && isset($value['$n']) && is_string($value['$n'])) {
            return match ($value['$n']) {
                'NaN' => NAN,
                'Infinity' => INF,
                '-Infinity' => -INF,
                default => self::fail('unknown non-finite number'),
            };
        }

        return array_map(fn(mixed $item): mixed => $this->unwire($item), $value);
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
}
