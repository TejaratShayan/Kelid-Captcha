<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;
use stdClass;
use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\FailureReason;
use TejaratShayan\Kelid\Challenge\KelidEvent;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Challenge\Verdict;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Exception\KelidException;
use TejaratShayan\Kelid\Exception\StoreException;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Motion\TraceLimits;
use TejaratShayan\Kelid\Pow\ProofOfWork;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Store\MemoryStore;
use TejaratShayan\Kelid\Tests\Support\FixedRandom;
use TejaratShayan\Kelid\Tests\Support\InterleavingStore;
use TejaratShayan\Kelid\Tests\Support\KelidWorld;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;
use TejaratShayan\Kelid\Tests\Support\RecordingStore;

/** Port of test/kelid.test.ts (the Kelid facade, not the gate). */
final class KelidTest extends TestCase
{
    /** @return iterable<string, array{PuzzleType}> */
    public static function types(): iterable
    {
        foreach (PuzzleType::cases() as $type) {
            yield $type->value => [$type];
        }
    }

    private static function expired(Verdict $verdict): void
    {
        self::assertFalse($verdict->ok);
        self::assertSame(FailureReason::Expired, $verdict->reason);
    }

    private static function invalid(Verdict $verdict): void
    {
        self::assertFalse($verdict->ok);
        self::assertSame(FailureReason::Invalid, $verdict->reason);
    }

    public function testRejectsAShortSecretAndNonsenseOptions(): void
    {
        $store = new MemoryStore();
        foreach ([
            [new KelidOptions('short', $store), 'secret'],
            [new KelidOptions(KelidWorld::SECRET, $store, ttlSeconds: 1), 'ttlSeconds'],
            [new KelidOptions(KelidWorld::SECRET, $store, ttlSeconds: 3601), 'ttlSeconds'],
            [new KelidOptions(KelidWorld::SECRET, $store, types: []), 'types'],
            [new KelidOptions(KelidWorld::SECRET, $store, powDifficulty: 0), 'difficulty'],
            [new KelidOptions(KelidWorld::SECRET, $store, powDifficulty: 50_000_001), 'difficulty'],
            [new KelidOptions(KelidWorld::SECRET, $store, minSolveMs: -1), 'minSolveMs'],
            [new KelidOptions(KelidWorld::SECRET, $store, checkbox: true, powDifficulty: false), 'proof of work'],
            [new KelidOptions(KelidWorld::SECRET, $store, checkbox: true, checkboxMinElapsedMs: -1), 'minElapsedMs'],
            [new KelidOptions(KelidWorld::SECRET, $store, ttlSeconds: 10, checkbox: true, checkboxMinElapsedMs: 10_001), 'minElapsedMs'],
        ] as [$options, $needle]) {
            try {
                new Kelid($options);
                self::fail('expected a ConfigException for ' . $needle);
            } catch (ConfigException $e) {
                self::assertStringContainsString($needle, $e->getMessage());
                self::assertSame('config', $e->reason);
            }
        }
    }

    public function testAcceptsTheBoundaryOptions(): void
    {
        $store = new MemoryStore();
        self::assertSame(10, (new Kelid(new KelidOptions(str_repeat('s', 16), $store, ttlSeconds: 10)))->ttlSeconds);
        self::assertSame(3600, (new Kelid(new KelidOptions(KelidWorld::SECRET, $store, ttlSeconds: 3600)))->ttlSeconds);
        self::assertSame(1, (new Kelid(new KelidOptions(KelidWorld::SECRET, $store, powDifficulty: 1)))->powDifficulty);
        self::assertSame(50_000_000, (new Kelid(new KelidOptions(KelidWorld::SECRET, $store, powDifficulty: 50_000_000)))->powDifficulty);
        $off = new Kelid(new KelidOptions(KelidWorld::SECRET, $store, powDifficulty: false));
        self::assertFalse($off->powEnabled());
        self::assertNull($off->powDifficulty);
        // The secret length counts bytes, as the reference does for a Buffer.
        self::assertInstanceOf(Kelid::class, Kelid::create(new KelidOptions(str_repeat("\xC3\xA9", 8), $store)));
    }

    public function testDefaultsMatchTheReference(): void
    {
        $kelid = new Kelid(new KelidOptions(KelidWorld::SECRET, new MemoryStore()));
        self::assertSame(120, $kelid->ttlSeconds);
        self::assertSame(100_000, $kelid->powDifficulty);
        self::assertTrue($kelid->powEnabled());
        self::assertFalse($kelid->checkboxEnabled);
        self::assertFalse($kelid->accessibleEnabled);
        self::assertNotContains(PuzzleType::Scale, PuzzleType::defaults());
    }

    #[DataProvider('types')]
    public function testIssuesAChallengeWithoutTheAnswer(PuzzleType $type): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: $type));
        self::assertSame($type, $challenge->type);
        self::assertMatchesRegularExpression('/^[0-9a-f]{32}$/', $challenge->id);
        self::assertStringStartsWith('data:image/png;base64,', (string) $challenge->image);
        self::assertSame(500, $challenge->pow['maxNumber'] ?? null);
        $text = json_encode($challenge, JSON_THROW_ON_ERROR);
        self::assertStringNotContainsString('tolerance', $text);
        self::assertStringNotContainsString('answer', $text);
        self::assertSame(120_000, (strtotime($challenge->expiresAt) - strtotime($challenge->issuedAt)) * 1000);
        self::assertSame('2023-11-14T22:13:20.000Z', $challenge->issuedAt);
        self::assertSame('2023-11-14T22:15:20.000Z', $challenge->expiresAt);
        self::assertEquals(new KelidEvent('challenge', $type->value), $w->lastEvent());
    }

    public function testTheWireFormatHasTheKeyOrderOfTheReference(): void
    {
        $w = new KelidWorld();
        $slider = $w->kelid->challenge(new ChallengeRequest('a', type: PuzzleType::Slider))->toArray();
        self::assertSame(
            ['id', 'level', 'type', 'image', 'width', 'height', 'piece', 'pieceWidth', 'pieceHeight', 'pow', 'issuedAt', 'expiresAt'],
            array_keys($slider),
        );
        self::assertSame(['algorithm', 'salt', 'challenge', 'maxNumber', 'signature'], array_keys($slider['pow'] ?? []));
        $swap = $w->kelid->challenge(new ChallengeRequest('a', type: PuzzleType::Swap))->toArray();
        self::assertSame(
            ['id', 'level', 'type', 'image', 'width', 'height', 'count', 'columns', 'rows', 'pow', 'issuedAt', 'expiresAt'],
            array_keys($swap),
        );
        $pow = $w->kelid->challenge(new ChallengeRequest('a', level: Level::Pow))->toArray();
        self::assertSame(['id', 'level', 'pow', 'issuedAt', 'expiresAt'], array_keys($pow));
    }

    public function testStoresTheRecordUnderTheReferenceKeyAndShape(): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'dev', type: PuzzleType::Rotate));
        $raw = $w->store->get('challenge:' . $challenge->id);
        self::assertNotNull($raw);
        $record = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
        self::assertSame(['action', 'bind', 'level', 'pow', 'issuedAtMs', 'puzzle', 'puzzleMac', 'soft'], array_keys($record));
        self::assertSame(substr(hash('sha256', 'dev'), 0, 32), $record['bind']);
        self::assertSame('captcha', $record['level']);
        self::assertSame(KelidWorld::START, $record['issuedAtMs']);
        self::assertSame(['kind' => 'rotate', 'shownAngle' => 100, 'tolerance' => 10], $record['puzzle']);
        self::assertSame(
            hash_hmac('sha256', 'puzzle.' . $challenge->id . '.{"kind":"rotate","shownAngle":100,"tolerance":10}', KelidWorld::SECRET),
            $record['puzzleMac'],
        );
        self::assertNull($record['soft']);
        $pow = $record['pow'];
        self::assertSame(['salt', 'challenge', 'maxNumber', 'signature'], array_keys($pow));
        self::assertSame(
            hash_hmac('sha256', 'SHA-256.' . $pow['salt'] . '.' . $pow['challenge'] . '.500', KelidWorld::SECRET),
            $pow['signature'],
        );
        self::assertMatchesRegularExpression('/^' . $challenge->id . '\.1700000120\.[0-9a-f]{16}$/', $pow['salt']);
        $unbound = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $record = json_decode((string) $w->store->get('challenge:' . $unbound->id), true, 32, JSON_THROW_ON_ERROR);
        self::assertSame('-', $record['bind']);
    }

    public function testTheChallengeKeyExpiresWithTheTtl(): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login'));
        $w->advance(119_999);
        self::assertNotNull($w->store->get('challenge:' . $challenge->id));
        $w->advance(1);
        self::assertNull($w->store->get('challenge:' . $challenge->id));
    }

    public function testRejectsABadAction(): void
    {
        $w = new KelidWorld();
        foreach (['', str_repeat('a', 129)] as $action) {
            try {
                $w->kelid->challenge(new ChallengeRequest($action));
                self::fail('expected ConfigException');
            } catch (ConfigException $e) {
                self::assertStringContainsString('action', $e->getMessage());
            }
        }
        self::assertInstanceOf(\TejaratShayan\Kelid\Challenge\IssuedChallenge::class, $w->kelid->challenge(new ChallengeRequest(str_repeat('a', 128))));
    }

    public function testNeverShowsTheTypeJustLeftAndHonoursTheConfiguredTypes(): void
    {
        $w = new KelidWorld(['types' => [PuzzleType::Slider, PuzzleType::Rotate]]);
        for ($i = 0; $i < 20; ++$i) {
            $next = $w->kelid->challenge(new ChallengeRequest('a', avoid: PuzzleType::Slider));
            self::assertSame(PuzzleType::Rotate, $next->type);
        }
        // Avoiding the only configured type falls back to the whole pool.
        $single = new KelidWorld(['types' => [PuzzleType::Slider]]);
        self::assertSame(PuzzleType::Slider, $single->kelid->challenge(new ChallengeRequest('a', avoid: PuzzleType::Slider))->type);
    }

    public function testNeverShowsTheTypeJustFailedForTheSameBinding(): void
    {
        $w = new KelidWorld(['types' => [PuzzleType::Slider, PuzzleType::Rotate]]);
        $c = $w->kelid->challenge(new ChallengeRequest('a', bindTo: 'dev', type: PuzzleType::Slider));
        $w->advance(5000);
        self::invalid($w->kelid->verify($w->solver->solve($c, ['x' => 1, 'y' => 1]), new VerifyContext('a', 'dev')));
        for ($i = 0; $i < 10; ++$i) {
            self::assertSame(PuzzleType::Rotate, $w->kelid->challenge(new ChallengeRequest('a', bindTo: 'dev'))->type);
        }
    }

    public function testOmitsProofOfWorkWhenOffAndIssuesAPowOnlyChallengeWhenOn(): void
    {
        $off = new KelidWorld(['powDifficulty' => false]);
        self::assertNull($off->kelid->challenge(new ChallengeRequest('a'))->pow);
        try {
            $off->kelid->challenge(new ChallengeRequest('a', level: Level::Pow));
            self::fail('expected a ConfigException');
        } catch (ConfigException $e) {
            self::assertStringContainsString('pow', $e->getMessage());
        }
        $on = new KelidWorld();
        $light = $on->kelid->challenge(new ChallengeRequest('a', level: Level::Pow));
        self::assertSame(Level::Pow, $light->level);
        self::assertNull($light->image);
        self::assertNull($light->type);
        $record = json_decode((string) $on->store->get('challenge:' . $light->id), true, 32, JSON_THROW_ON_ERROR);
        self::assertNull($record['puzzle']);
        self::assertNull($record['puzzleMac']);
    }

    public function testThePerChallengeDifficultyOverride(): void
    {
        $w = new KelidWorld();
        self::assertSame(2000, $w->kelid->challenge(new ChallengeRequest('a', powDifficulty: 2000))->pow['maxNumber'] ?? null);
        self::assertSame(ProofOfWork::HARD_MAX, $w->kelid->challenge(new ChallengeRequest('a', powDifficulty: 99_000_000))->pow['maxNumber'] ?? null);
        self::assertSame(500, $w->kelid->challenge(new ChallengeRequest('a', powDifficulty: 0))->pow['maxNumber'] ?? null);
        self::assertSame(500, $w->kelid->challenge(new ChallengeRequest('a', powDifficulty: -5))->pow['maxNumber'] ?? null);
        $off = new KelidWorld(['powDifficulty' => false]);
        self::assertNull($off->kelid->challenge(new ChallengeRequest('a', powDifficulty: 2000))->pow);
    }

    #[DataProvider('types')]
    public function testAcceptsAHumanSolution(PuzzleType $type): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: $type));
        $w->advance(5000);
        $verdict = $w->kelid->verify($w->solver->solve($challenge), new VerifyContext('login'));
        self::assertTrue($verdict->ok, 'event: ' . json_encode($w->lastEvent()));
        self::assertNotNull($verdict->proof);
        self::assertSame('login', $verdict->proof->action);
        self::assertSame(Level::Captcha, $verdict->proof->level);
        self::assertSame($type, $verdict->proof->type);
        self::assertFalse($verdict->proof->accessible);
        self::assertNull($verdict->proof->input);
        self::assertSame($w->now, $verdict->proof->verifiedAt);
        self::assertEquals(new KelidEvent('verify', $type->value, 'ok'), $w->lastEvent());
    }

    public function testAnswersExpiredForAnUnknownUsedOrLapsedChallengeNeverJudgingIt(): void
    {
        $w = new KelidWorld();
        self::expired($w->kelid->verify(['id' => str_repeat('a', 32), 'powNumber' => 0], new VerifyContext('login')));
        self::assertEquals(new KelidEvent('verify', 'none', 'unknown'), $w->lastEvent());
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Icons));
        $solution = $w->solver->solve($challenge);
        $w->advance(121_000);
        self::expired($w->kelid->verify($solution, new VerifyContext('login')));
    }

    public function testAnswersInvalidForWrongAnswersBadProofOfWorkBadTraceAndMalformedInput(): void
    {
        $w = new KelidWorld();
        $wrong = function (array $patch, PuzzleType $type = PuzzleType::Slider) use ($w): Verdict {
            $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: $type));
            $w->advance(5000);

            return $w->kelid->verify($patch + $w->solver->solve($challenge), new VerifyContext('login'));
        };
        self::invalid($wrong(['x' => 5, 'y' => 5]));
        self::assertSame('wrong', $w->lastEvent()->outcome);
        self::invalid($wrong(['powNumber' => 999_999]));
        self::assertSame('pow', $w->lastEvent()->outcome);
        self::invalid($wrong(['trace' => []]));
        self::assertSame('trace', $w->lastEvent()->outcome);
        self::invalid($wrong(['type' => 'rotate']));
        self::assertSame('wrong', $w->lastEvent()->outcome);
        foreach (['nope', ['id' => 'x'], ['id' => str_repeat('a', 32), 'taps' => 'x'], null, 5, []] as $garbage) {
            self::invalid($w->kelid->verify($garbage, new VerifyContext('login')));
            self::assertEquals(new KelidEvent('verify', 'none', 'malformed'), $w->lastEvent());
        }
    }

    public function testRefusesAnAnswerThatArrivesFasterThanAPersonCanGiveIt(): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $w->advance(100);
        self::invalid($w->kelid->verify($w->solver->solve($challenge), new VerifyContext('login')));
        self::assertSame('too-fast', $w->lastEvent()->outcome);
        // Exactly the minimum passes.
        $again = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $w->advance(800);
        self::assertTrue($w->kelid->verify($w->solver->solve($again), new VerifyContext('login'))->ok);
        $edge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $w->advance(799);
        self::invalid($w->kelid->verify($w->solver->solve($edge), new VerifyContext('login')));
    }

    public function testBurnsTheChallengeOnAWrongAnswer(): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(5000);
        $good = $w->solver->solve($challenge);
        self::invalid($w->kelid->verify(['x' => 1, 'y' => 1] + $good, new VerifyContext('login')));
        self::expired($w->kelid->verify($good, new VerifyContext('login')));
    }

    public function testIsSingleUseWhenAnotherRequestInterleavesInsideTheReadAndDelete(): void
    {
        foreach ([true, false] as $before) {
            $clock = new stdClass();
            $clock->now = KelidWorld::START;
            $inner = new MemoryStore(static fn(): int => $clock->now);
            $verdicts = [];
            $solution = null;
            $kelidRef = new stdClass();
            $store = new InterleavingStore($inner, static function () use (&$verdicts, &$solution, $kelidRef): void {
                /** @var Kelid $kelid */
                $kelid = $kelidRef->kelid;
                $verdicts[] = $kelid->verify($solution, new VerifyContext('login'));
            }, $before);
            $w = new KelidWorld([], $store);
            $kelidRef->kelid = $w->kelid;
            $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Icons));
            $w->advance(5000);
            $solution = $w->solver->solve($challenge);
            $verdicts[] = $w->kelid->verify($solution, new VerifyContext('login'));
            self::assertCount(2, $verdicts);
            self::assertCount(1, array_filter($verdicts, static fn(Verdict $v): bool => $v->ok));
            foreach ($verdicts as $verdict) {
                if (!$verdict->ok) {
                    self::assertSame(FailureReason::Expired, $verdict->reason);
                }
            }
        }
    }

    public function testBindsAChallengeToItsActionAndToBindTo(): void
    {
        $w = new KelidWorld();
        $bound = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'device-1', type: PuzzleType::Rotate));
        $w->advance(5000);
        $solution = $w->solver->solve($bound);
        self::expired($w->kelid->verify($solution, new VerifyContext('login', 'device-2')));
        self::assertSame('mismatch', $w->lastEvent()->outcome);
        // Consumed by the mismatch: the right binding no longer works either.
        self::expired($w->kelid->verify($solution, new VerifyContext('login', 'device-1')));

        $again = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'device-1', type: PuzzleType::Rotate));
        $w->advance(5000);
        self::expired($w->kelid->verify($w->solver->solve($again), new VerifyContext('signup', 'device-1')));

        $third = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'device-1', type: PuzzleType::Rotate));
        $w->advance(5000);
        self::assertFalse($w->kelid->verify($w->solver->solve($third), new VerifyContext('login'))->ok);

        $ok = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'device-1', type: PuzzleType::Rotate));
        $w->advance(5000);
        $verdict = $w->kelid->verify($w->solver->solve($ok), new VerifyContext('login', 'device-1'));
        self::assertTrue($verdict->ok);
        self::assertSame('device-1', $verdict->proof?->bindTo);
    }

    public function testAPowLevelChallengeNeverSatisfiesAPuzzleRequirementButAPuzzleSatisfiesPow(): void
    {
        $w = new KelidWorld();
        $light = $w->kelid->challenge(new ChallengeRequest('a', level: Level::Pow));
        $w->advance(5000);
        self::assertFalse($w->kelid->verify($w->solver->solve($light), new VerifyContext('a'))->ok);
        self::assertSame('level', $w->lastEvent()->outcome);
        $light2 = $w->kelid->challenge(new ChallengeRequest('a', level: Level::Pow));
        $verdict = $w->kelid->verify($w->solver->solve($light2), new VerifyContext('a', required: Level::Pow));
        self::assertTrue($verdict->ok);
        self::assertSame(Level::Pow, $verdict->proof?->level);
        self::assertNull($verdict->proof?->type);
        $puzzle = $w->kelid->challenge(new ChallengeRequest('a', type: PuzzleType::Rotate));
        $w->advance(5000);
        self::assertTrue($w->kelid->verify($w->solver->solve($puzzle), new VerifyContext('a', required: Level::Pow))->ok);
    }

    public function testRejectsATamperedStoreEntry(): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $key = 'challenge:' . $challenge->id;
        $stored = json_decode((string) $w->store->get($key), true, 32, JSON_THROW_ON_ERROR);
        $stored['puzzle']['shownAngle'] = 0;
        $w->store->set($key, json_encode($stored, JSON_THROW_ON_ERROR), 100);
        $w->advance(5000);
        self::invalid($w->kelid->verify($w->solver->solve($challenge), new VerifyContext('login')));
        self::assertSame('tampered', $w->lastEvent()->outcome);
    }

    public function testRejectsATamperedPowRecordAndAnUnsignedPuzzle(): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $key = 'challenge:' . $challenge->id;
        $stored = json_decode((string) $w->store->get($key), true, 32, JSON_THROW_ON_ERROR);
        $stored['pow']['maxNumber'] = 1_000_000;
        $w->store->set($key, json_encode($stored, JSON_THROW_ON_ERROR), 100);
        $w->advance(5000);
        self::invalid($w->kelid->verify($w->solver->solve($challenge), new VerifyContext('login')));
        self::assertSame('tampered', $w->lastEvent()->outcome);

        $second = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $stored = json_decode((string) $w->store->get('challenge:' . $second->id), true, 32, JSON_THROW_ON_ERROR);
        $stored['puzzleMac'] = null;
        $w->store->set('challenge:' . $second->id, json_encode($stored, JSON_THROW_ON_ERROR), 100);
        $w->advance(5000);
        self::invalid($w->kelid->verify($w->solver->solve($second), new VerifyContext('login')));
        self::assertSame('tampered', $w->lastEvent()->outcome);

        $third = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $stored = json_decode((string) $w->store->get('challenge:' . $third->id), true, 32, JSON_THROW_ON_ERROR);
        $stored['puzzle'] = null;
        $w->store->set('challenge:' . $third->id, json_encode($stored, JSON_THROW_ON_ERROR), 100);
        $w->advance(5000);
        self::invalid($w->kelid->verify($w->solver->solve($third), new VerifyContext('login')));
        self::assertSame('tampered', $w->lastEvent()->outcome);
    }

    public function testAStoredRecordThatIsNotARecordIsRefusedAndConsumed(): void
    {
        $w = new KelidWorld();
        $id = str_repeat('b', 32);
        foreach (['not json', '[]', '"x"', 'null', '{"action":"a"}', '{"action":"a","bind":"-","level":"nope","issuedAtMs":1}'] as $garbage) {
            $w->store->set('challenge:' . $id, $garbage, 100);
            self::invalid($w->kelid->verify(['id' => $id], new VerifyContext('a')));
            self::assertSame('tampered', $w->lastEvent()->outcome, $garbage);
            self::assertNull($w->store->get('challenge:' . $id));
        }
    }

    public function testCanSwitchTheMotionCheckOffAndItsLimitsCanBeTuned(): void
    {
        $off = new KelidWorld(['trace' => false]);
        $challenge = $off->kelid->challenge(new ChallengeRequest('a', type: PuzzleType::Rotate));
        $off->advance(5000);
        self::assertTrue($off->kelid->verify($off->solver->solve($challenge, ['trace' => []]), new VerifyContext('a'))->ok);

        $strict = new KelidWorld(['traceLimits' => new TraceLimits(minDragDurationMs: 60_000)]);
        $c2 = $strict->kelid->challenge(new ChallengeRequest('a', type: PuzzleType::Rotate));
        $strict->advance(5000);
        self::assertFalse($strict->kelid->verify($strict->solver->solve($c2), new VerifyContext('a'))->ok);
    }

    public function testReportsEventsToTheObserverAndSurvivesAnObserverThatThrows(): void
    {
        $seen = [];
        $w = new KelidWorld(['onEvent' => static function (KelidEvent $event) use (&$seen): void {
            $seen[] = $event;
            throw new RuntimeException('observer bug');
        }]);
        $challenge = $w->kelid->challenge(new ChallengeRequest('a', type: PuzzleType::Rotate));
        $w->advance(5000);
        self::assertTrue($w->kelid->verify($w->solver->solve($challenge), new VerifyContext('a'))->ok);
        self::assertEquals([new KelidEvent('challenge', 'rotate'), new KelidEvent('verify', 'rotate', 'ok')], $seen);
    }

    public function testSupportsTheOptInAccessibleChallenge(): void
    {
        $disabled = new KelidWorld();
        try {
            $disabled->kelid->challenge(new ChallengeRequest('login', accessible: true));
            self::fail('expected a KelidException');
        } catch (KelidException $e) {
            self::assertSame('config', $e->reason);
        }

        $w = new KelidWorld(['accessible' => true, 'locale' => 'fa']);
        self::assertTrue($w->kelid->accessibleEnabled);
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', accessible: true));
        self::assertTrue($challenge->accessible);
        self::assertGreaterThan(5, strlen((string) $challenge->prompt));
        self::assertNull($challenge->image);
        self::assertEquals(new KelidEvent('challenge', 'accessible'), $w->lastEvent());
        // English even with locale 'fa'.
        for ($i = 0; $i < 20; ++$i) {
            self::assertMatchesRegularExpression('/^[ -~]+$/', (string) $w->kelid->challenge(new ChallengeRequest('login', accessible: true))->prompt);
        }
        $expectedOf = static function (KelidWorld $w, string $id): string {
            $record = json_decode((string) $w->store->get('challenge:' . $id), true, 32, JSON_THROW_ON_ERROR);
            self::assertSame('accessible', $record['puzzle']['kind']);

            return $record['puzzle']['expected'];
        };
        $expected = $expectedOf($w, $challenge->id);

        // Too fast is still rejected.
        $fast = $w->kelid->verify(['id' => $challenge->id, 'powNumber' => KnownPuzzles::powNumber($challenge), 'text' => $expected, 'input' => 'keyboard'], new VerifyContext('login'));
        self::invalid($fast);
        self::assertEquals(new KelidEvent('verify', 'accessible', 'too-fast'), $w->lastEvent());

        // Another one, answered with Persian digits, upper case and whitespace.
        $c2 = $w->kelid->challenge(new ChallengeRequest('login', accessible: true));
        $expected2 = $expectedOf($w, $c2->id);
        $persian = '  ' . strtr(strtoupper($expected2), ['0' => '۰', '1' => '۱', '2' => '۲', '3' => '۳', '4' => '۴', '5' => '۵', '6' => '۶', '7' => '۷', '8' => '۸', '9' => '۹']) . '  ';
        $w->advance(2000);
        $ok = $w->kelid->verify(['id' => $c2->id, 'powNumber' => KnownPuzzles::powNumber($c2), 'text' => $persian, 'input' => 'keyboard'], new VerifyContext('login'));
        self::assertTrue($ok->ok, json_encode([$w->lastEvent(), $expected2, $persian]));
        self::assertTrue($ok->proof?->accessible);
        self::assertNull($ok->proof?->type);

        // A wrong text.
        $c3 = $w->kelid->challenge(new ChallengeRequest('login', accessible: true));
        $w->advance(2000);
        self::invalid($w->kelid->verify(['id' => $c3->id, 'powNumber' => KnownPuzzles::powNumber($c3), 'text' => 'definitely wrong', 'input' => 'keyboard'], new VerifyContext('login')));
        self::assertEquals(new KelidEvent('verify', 'accessible', 'wrong'), $w->lastEvent());
    }

    public function testRejectsReplayedPointerDragTracesAcrossDifferentChallenges(): void
    {
        $w = new KelidWorld();
        $c1 = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(2000);
        $s1 = $w->solver->solve($c1);
        self::assertTrue($w->kelid->verify($s1, new VerifyContext('login'))->ok);

        $c2 = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(2000);
        $s2 = $w->solver->solve($c2, ['trace' => $s1['trace']]);
        self::invalid($w->kelid->verify($s2, new VerifyContext('login')));
        self::assertEquals(new KelidEvent('verify', 'slider', 'trace', 'replayed-trace'), $w->lastEvent());
    }

    public function testTheReplayCheckCanBeSwitchedOff(): void
    {
        $w = new KelidWorld(['detectTraceReplay' => false]);
        $c1 = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(2000);
        $s1 = $w->solver->solve($c1);
        self::assertTrue($w->kelid->verify($s1, new VerifyContext('login'))->ok);
        $c2 = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(2000);
        self::assertTrue($w->kelid->verify($w->solver->solve($c2, ['trace' => $s1['trace']]), new VerifyContext('login'))->ok);
    }

    public function testAnUnavailableStoreIsThrownNotSwallowed(): void
    {
        $recording = new RecordingStore(static fn(): int => KelidWorld::START);
        $w = new KelidWorld([], $recording);
        $recording->down = true;
        $this->expectException(StoreException::class);
        $w->kelid->verify(['id' => str_repeat('c', 32)], new VerifyContext('a'));
    }

    public function testAChallengeIdCollisionNeverOverwritesAPendingChallenge(): void
    {
        $a = new KelidWorld([], null, 'same');
        $b = new Kelid(new KelidOptions(
            KelidWorld::SECRET,
            $a->store,
            powDifficulty: 5,
            clock: $a->clock(),
            random: new FixedRandom('same'),
            puzzleSource: static fn(PuzzleType $t): GeneratedPuzzle => KnownPuzzles::source($t),
        ));
        $first = $a->kelid->challenge(new ChallengeRequest('a'));
        $before = $a->store->get('challenge:' . $first->id);
        try {
            $b->challenge(new ChallengeRequest('a'));
            self::fail('expected a collision');
        } catch (KelidException $e) {
            self::assertSame('store', $e->reason);
        }
        self::assertSame($before, $a->store->get('challenge:' . $first->id));
    }

    public function testProofOfWorkIsSolvableAndItsAnswerIsChecked(): void
    {
        self::assertNull(ProofOfWork::solve('abc', '', 100));
        self::assertSame(7, ProofOfWork::solve('abc', hash('sha256', 'abc7'), 100));
        self::assertTrue(ProofOfWork::check('abc', hash('sha256', 'abc7'), 100, 7));
        self::assertFalse(ProofOfWork::check('abc', hash('sha256', 'abc7'), 100, 8));
        self::assertFalse(ProofOfWork::check('abc', hash('sha256', 'abc7'), 5, 7));
        self::assertFalse(ProofOfWork::check('abc', hash('sha256', 'abc7'), 100, -7));
        self::assertTrue(ProofOfWork::check('abc', hash('sha256', 'abc0'), 100, 0));
    }

    public function testTheKnownAnswerHelperIsConsistent(): void
    {
        self::assertSame(262, KnownPuzzles::humanAnswer(PuzzleType::Rotate)['angle']);
    }
}
