<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\FailureReason;
use TejaratShayan\Kelid\Challenge\KelidEvent;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Store\MemoryStore;
use TejaratShayan\Kelid\Tests\Support\KelidWorld;
use TejaratShayan\Kelid\Tests\Support\RecordingStore;

/** Port of the Kelid-level parts of test/security-hardening.test.ts. */
final class KelidSecurityTest extends TestCase
{
    /** @return array<string, mixed> */
    private static function record(KelidWorld $w, string $id): array
    {
        $raw = $w->store->get('challenge:' . $id);
        self::assertNotNull($raw);

        return json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    }

    private static function put(KelidWorld $w, string $id, array $record): void
    {
        $w->store->set('challenge:' . $id, json_encode($record, JSON_THROW_ON_ERROR), 100);
    }

    public function testAWrongAnswerBurnsTheChallengeAndOnlyEverSaysInvalid(): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(2000);
        $wrong = $w->solver->solve($challenge, ['x' => 1, 'y' => 1]);
        $verdict = $w->kelid->verify($wrong, new VerifyContext('login'));
        self::assertFalse($verdict->ok);
        self::assertSame(FailureReason::Invalid, $verdict->reason);
        self::assertNull($verdict->proof);
        // The correct answer afterwards is no longer accepted: no second guess on one puzzle.
        $right = $w->solver->solve($challenge);
        self::assertSame(FailureReason::Expired, $w->kelid->verify($right, new VerifyContext('login'))->reason);
    }

    public function testRejectsAReplayedKeyboardTraceAsWellAsAPointerTrace(): void
    {
        $w = new KelidWorld();
        $first = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Scale));
        $s1 = $w->solver->solve($first);
        $w->advance(2000);
        self::assertTrue($w->kelid->verify($s1, new VerifyContext('login'))->ok);

        $second = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Scale));
        $s2 = $w->solver->solve($second, ['trace' => $s1['trace']]);
        $w->advance(2000);
        $verdict = $w->kelid->verify($s2, new VerifyContext('login'));
        self::assertSame(FailureReason::Invalid, $verdict->reason);
        self::assertEquals(new KelidEvent('verify', 'scale', 'trace', 'replayed-trace'), $w->lastEvent());
    }

    public function testRejectsARecordedPointerTraceReplayedShiftedInTimeAndSpace(): void
    {
        $w = new KelidWorld();
        $first = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $s1 = $w->solver->solve($first);
        $w->advance(2000);
        self::assertTrue($w->kelid->verify($s1, new VerifyContext('login'))->ok);

        // The same drag replayed later and elsewhere on the page (every delta unchanged).
        $shifted = array_map(static fn(array $s): array => ['t' => $s['t'] + 37, 'x' => $s['x'] + 11, 'y' => $s['y'] - 6], $s1['trace']);
        $second = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $s2 = $w->solver->solve($second, ['trace' => $shifted]);
        $w->advance(2000);
        self::assertSame(FailureReason::Invalid, $w->kelid->verify($s2, new VerifyContext('login'))->reason);
        self::assertSame('replayed-trace', $w->lastEvent()->finding);
    }

    public function testTheTraceReplayMemoryLastsTenMinutes(): void
    {
        $w = new KelidWorld();
        $first = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $s1 = $w->solver->solve($first);
        $w->advance(2000);
        self::assertTrue($w->kelid->verify($s1, new VerifyContext('login'))->ok);
        $w->advance(601_000);
        $second = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(2000);
        self::assertTrue($w->kelid->verify($w->solver->solve($second, ['trace' => $s1['trace']]), new VerifyContext('login'))->ok);
    }

    public function testAWrongAnswerLeavesNoReplayFingerprintAndNoLastTypeForAnUnboundClient(): void
    {
        $recording = new RecordingStore(static fn(): int => KelidWorld::START);
        $w = new KelidWorld([], $recording);
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(2000);
        $recording->takeCalls();
        $w->kelid->verify($w->solver->solve($challenge, ['x' => 1, 'y' => 1]), new VerifyContext('login'));
        $calls = array_map(static fn(array $c): string => $c[0] . ':' . substr((string) $c[1], 0, 6), $recording->takeCalls());
        self::assertSame(['getDel:challe'], $calls);
    }

    public function testRemembersTheFailedTypeOnlyForABoundClientAndOnlyForAPuzzle(): void
    {
        $recording = new RecordingStore(static fn(): int => KelidWorld::START);
        $w = new KelidWorld(['accessible' => true], $recording);
        $unbound = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(2000);
        $recording->takeCalls();
        $w->kelid->verify($w->solver->solve($unbound, ['x' => 1, 'y' => 1]), new VerifyContext('login'));
        self::assertSame(['getDel'], array_column($recording->takeCalls(), 0));

        $bound = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'dev', type: PuzzleType::Slider));
        $w->advance(2000);
        $recording->takeCalls();
        $w->kelid->verify($w->solver->solve($bound, ['x' => 1, 'y' => 1]), new VerifyContext('login', 'dev'));
        $calls = $recording->takeCalls();
        self::assertSame(['getDel', 'set'], array_column($calls, 0));
        self::assertSame(['last:' . substr(hash('sha256', 'dev'), 0, 32), 'slider', 600], array_slice($calls[1], 1));

        $pow = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'dev', level: \TejaratShayan\Kelid\Challenge\Level::Pow));
        $recording->takeCalls();
        $w->kelid->verify(['id' => $pow->id, 'powNumber' => 99_999], new VerifyContext('login', 'dev', \TejaratShayan\Kelid\Challenge\Level::Pow));
        self::assertSame(['getDel'], array_column($recording->takeCalls(), 0));

        $accessible = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'dev', accessible: true));
        $recording->takeCalls();
        $w->kelid->verify(['id' => $accessible->id, 'powNumber' => 0, 'text' => 'wrong'], new VerifyContext('login', 'dev'));
        self::assertSame(['getDel'], array_column($recording->takeCalls(), 0));
    }

    public function testAFailureToRememberTheFailedTypeNeverBreaksTheVerdict(): void
    {
        $failing = new class (new MemoryStore(static fn(): int => KelidWorld::START)) implements \TejaratShayan\Kelid\Store\StoreInterface {
            public function __construct(private readonly MemoryStore $inner) {}

            public function set(string $key, string $value, int $ttlSeconds, bool $nx = false): bool
            {
                if (str_starts_with($key, 'last:')) {
                    throw new \TejaratShayan\Kelid\Exception\StoreException('down');
                }

                return $this->inner->set($key, $value, $ttlSeconds, $nx);
            }

            public function get(string $key): ?string
            {
                return $this->inner->get($key);
            }

            public function getDel(string $key): ?string
            {
                return $this->inner->getDel($key);
            }

            public function del(string ...$keys): int
            {
                return $this->inner->del(...$keys);
            }

            public function incr(string $key, int $ttlSeconds): int
            {
                return $this->inner->incr($key, $ttlSeconds);
            }

            public function windowHit(string $key, int $nowMs, int $windowMs, int $limit): array
            {
                return $this->inner->windowHit($key, $nowMs, $windowMs, $limit);
            }

            public function windowAdd(string $key, int $nowMs, int $retainMs, int $maxEntries): void
            {
                $this->inner->windowAdd($key, $nowMs, $retainMs, $maxEntries);
            }

            public function windowCount(string $key, int $sinceMs): int
            {
                return $this->inner->windowCount($key, $sinceMs);
            }

            public function distinctAdd(string $key, string $member, int $ttlSeconds, int $cap): int
            {
                return $this->inner->distinctAdd($key, $member, $ttlSeconds, $cap);
            }

            public function distinctCount(string $key): int
            {
                return $this->inner->distinctCount($key);
            }

            public function distinctHas(string $key, string $member): bool
            {
                return $this->inner->distinctHas($key, $member);
            }
        };
        $w = new KelidWorld([], $failing);
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'dev', type: PuzzleType::Slider));
        $w->advance(2000);
        $verdict = $w->kelid->verify($w->solver->solve($challenge, ['x' => 1, 'y' => 1]), new VerifyContext('login', 'dev'));
        self::assertSame(FailureReason::Invalid, $verdict->reason);
    }

    public function testAMacThatDiffersInOneCharacterCaseOrLengthIsTampering(): void
    {
        $w = new KelidWorld();
        $variants = [
            'one character' => static fn(string $mac): string => ($mac[0] === 'a' ? 'b' : 'a') . substr($mac, 1),
            'upper case' => static fn(string $mac): string => strtoupper($mac),
            'truncated' => static fn(string $mac): string => substr($mac, 0, 63),
            'extended' => static fn(string $mac): string => $mac . '0',
            'empty' => static fn(string $mac): string => '',
        ];
        foreach ($variants as $name => $mutate) {
            $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
            $record = self::record($w, $challenge->id);
            $record['puzzleMac'] = $mutate($record['puzzleMac']);
            self::put($w, $challenge->id, $record);
            $w->advance(2000);
            $verdict = $w->kelid->verify($w->solver->solve($challenge), new VerifyContext('login'));
            self::assertSame(FailureReason::Invalid, $verdict->reason, $name);
            self::assertSame('tampered', $w->lastEvent()->outcome, $name);
        }
    }

    public function testAnAnswerForAnotherChallengeIdCannotBeSplicedIn(): void
    {
        $w = new KelidWorld();
        $a = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $b = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $recordA = self::record($w, $a->id);
        $recordB = self::record($w, $b->id);
        // B keeps its own pow but takes A's (valid for A) answer and MAC.
        $recordB['puzzle'] = $recordA['puzzle'];
        $recordB['puzzleMac'] = $recordA['puzzleMac'];
        self::put($w, $b->id, $recordB);
        $w->advance(2000);
        self::assertFalse($w->kelid->verify($w->solver->solve($b), new VerifyContext('login'))->ok);
        self::assertSame('tampered', $w->lastEvent()->outcome);
    }

    public function testChangingTheBindActionOrLevelOfARecordIsDetectedOrHarmless(): void
    {
        $w = new KelidWorld();
        // Raising a pow record to captcha level has no puzzle to judge: tampered, never ok.
        $light = $w->kelid->challenge(new ChallengeRequest('login', level: \TejaratShayan\Kelid\Challenge\Level::Pow));
        $record = self::record($w, $light->id);
        $record['level'] = 'captcha';
        self::put($w, $light->id, $record);
        $w->advance(2000);
        self::assertFalse($w->kelid->verify(['id' => $light->id, 'powNumber' => \TejaratShayan\Kelid\Tests\Support\KnownPuzzles::powNumber($light)], new VerifyContext('login'))->ok);
        self::assertSame('tampered', $w->lastEvent()->outcome);
    }

    public function testNothingSecretIsInAnExceptionMessage(): void
    {
        $secret = 'a-very-secret-value-0123456789';
        foreach ([
            new KelidOptions($secret, new MemoryStore(), ttlSeconds: 1),
            new KelidOptions($secret, new MemoryStore(), powDifficulty: 0),
        ] as $options) {
            try {
                new Kelid($options);
                self::fail('expected a ConfigException');
            } catch (ConfigException $e) {
                self::assertStringNotContainsString($secret, $e->getMessage() . $e->getTraceAsString());
            }
        }
    }

    public function testEveryComparisonOfASecretDerivedValueIsConstantTime(): void
    {
        $source = (string) file_get_contents(__DIR__ . '/../../src/Kelid.php');
        // MAC, pow signature, bind and soft context: four timing-safe comparisons, none done with ===.
        self::assertGreaterThanOrEqual(4, substr_count($source, 'hash_equals('));
        self::assertDoesNotMatchRegularExpression('/(?:puzzleMac|signature|softKey|bindKey)\([^)]*\)\s*(?:===|!==)/', $source);
        self::assertDoesNotMatchRegularExpression('/(?:===|!==)\s*\$this->(?:puzzleMac|softKey|bindKey)\(/', $source);
    }

    public function testMalformedInputNeverTouchesTheStore(): void
    {
        $recording = new RecordingStore(static fn(): int => KelidWorld::START);
        $w = new KelidWorld([], $recording);
        $recording->takeCalls();
        $huge = ['id' => str_repeat('a', 32), 'trace' => array_fill(0, 100_000, ['t' => 0, 'x' => 1, 'y' => 1]), 'text' => str_repeat('x', 1_000_000)];
        foreach ([$huge, 'x', null, ['id' => 'nope'], ['id' => str_repeat('a', 32), 'x' => 'big']] as $raw) {
            $verdict = $w->kelid->verify($raw, new VerifyContext('login'));
            self::assertSame(FailureReason::Invalid, $verdict->reason);
        }
        self::assertSame([], $recording->takeCalls());
    }

    public function testAnUnknownIdCostsOneAtomicReadAndNoWrite(): void
    {
        $recording = new RecordingStore(static fn(): int => KelidWorld::START);
        $w = new KelidWorld([], $recording);
        $recording->takeCalls();
        $w->kelid->verify(['id' => str_repeat('d', 32)], new VerifyContext('login'));
        self::assertSame([['getDel', 'challenge:' . str_repeat('d', 32)]], $recording->takeCalls());
    }
}
