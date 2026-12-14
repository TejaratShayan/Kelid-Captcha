<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use stdClass;
use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\FailureReason;
use TejaratShayan\Kelid\Challenge\IssuedChallenge;
use TejaratShayan\Kelid\Challenge\KelidEvent;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Challenge\Verdict;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Store\MemoryStore;
use TejaratShayan\Kelid\Tests\Support\InterleavingStore;
use TejaratShayan\Kelid\Tests\Support\KelidWorld;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;
use TejaratShayan\Kelid\Tests\Support\TraceFixtures;

/** Port of the Kelid-level parts of test/checkbox.test.ts (the gate parts live elsewhere). */
final class KelidCheckboxTest extends TestCase
{
    private int $seed = 100;

    private static function world(): KelidWorld
    {
        return new KelidWorld(['checkbox' => true, 'powDifficulty' => 300]);
    }

    private static function box(KelidWorld $w): IssuedChallenge
    {
        return $w->kelid->challenge(new ChallengeRequest('login', level: Level::Checkbox));
    }

    /**
     * What a person who moved the mouse to the box and clicked it sends (a fresh trace every time).
     *
     * @param array<string, mixed> $overrides a null value removes the field
     *
     * @return array<string, mixed>
     */
    private function pointerAnswer(array $overrides = []): array
    {
        ++$this->seed;
        $trace = TraceFixtures::humanDrag(8, 140, seed: $this->seed, durationMs: 700, fromY: 28, toY: 28);
        $last = $trace[count($trace) - 1];

        return self::merge([
            'type' => 'checkbox', 'input' => 'pointer', 'click' => ['x' => $last->x, 'y' => $last->y],
            'box' => ['width' => 300, 'height' => 56], 'elapsedMs' => 2500, 'trace' => KnownPuzzles::traceBody($trace),
        ], $overrides);
    }

    /** @return array<string, mixed> */
    private static function keyboardAnswer(): array
    {
        return ['type' => 'checkbox', 'input' => 'keyboard', 'click' => ['x' => 150, 'y' => 28], 'box' => ['width' => 300, 'height' => 56], 'elapsedMs' => 2500];
    }

    /**
     * @param array<string, mixed> $base
     * @param array<string, mixed> $overrides
     *
     * @return array<string, mixed>
     */
    private static function merge(array $base, array $overrides): array
    {
        foreach ($overrides as $key => $value) {
            if ($value === null) {
                unset($base[$key]);
            } else {
                $base[$key] = $value;
            }
        }

        return $base;
    }

    /**
     * @param array<string, mixed>|null $answer
     * @param array<string, mixed>      $overrides
     *
     * @return array<string, mixed>
     */
    private function solveBox(IssuedChallenge $challenge, ?array $answer = null, array $overrides = []): array
    {
        return self::merge(['id' => $challenge->id, 'powNumber' => KnownPuzzles::powNumber($challenge)] + ($answer ?? $this->pointerAnswer()), $overrides);
    }

    private static function escalate(Verdict $verdict): void
    {
        self::assertFalse($verdict->ok);
        self::assertSame(FailureReason::Escalate, $verdict->reason);
    }

    private static function invalid(Verdict $verdict): void
    {
        self::assertFalse($verdict->ok);
        self::assertSame(FailureReason::Invalid, $verdict->reason);
    }

    private static function context(?string $bind = null, ?array $soft = null): VerifyContext
    {
        return new VerifyContext('login', $bind, Level::Checkbox, $soft);
    }

    public function testIsProofOfWorkAndAClickWithNoPuzzleAndAnHmacBoundPow(): void
    {
        $w = self::world();
        $challenge = self::box($w);
        self::assertSame(Level::Checkbox, $challenge->level);
        self::assertMatchesRegularExpression('/^[0-9a-f]{32}$/', $challenge->id);
        self::assertMatchesRegularExpression('/^[0-9a-f]{64}$/', (string) ($challenge->pow['signature'] ?? ''));
        self::assertNull($challenge->type);
        self::assertNull($challenge->image);
        self::assertSame(120, strtotime($challenge->expiresAt) - strtotime($challenge->issuedAt));
        self::assertEquals(new KelidEvent('challenge', 'none'), $w->lastEvent());
        $record = json_decode((string) $w->store->get('challenge:' . $challenge->id), true, 32, JSON_THROW_ON_ERROR);
        self::assertNull($record['puzzle']);
        self::assertNull($record['soft']);
    }

    public function testExistsOnlyWhenEnabledAndNeedsProofOfWork(): void
    {
        $w = new KelidWorld(['powDifficulty' => 300]);
        self::assertFalse($w->kelid->checkboxEnabled);
        try {
            self::box($w);
            self::fail('expected ConfigException');
        } catch (ConfigException $e) {
            self::assertSame('config', $e->reason);
        }
        self::assertTrue(self::world()->kelid->checkboxEnabled);
    }

    public function testPassesAHumanLikePointerApproachAndProvesLevelCheckbox(): void
    {
        $w = self::world();
        $challenge = self::box($w);
        $w->advance(3000);
        $verdict = $w->kelid->verify($this->solveBox($challenge), self::context());
        self::assertTrue($verdict->ok, json_encode($w->lastEvent()));
        self::assertSame(Level::Checkbox, $verdict->proof?->level);
        self::assertSame('login', $verdict->proof?->action);
        self::assertSame('pointer', $verdict->proof?->input);
        self::assertNull($verdict->proof?->type);
        self::assertEquals(new KelidEvent('verify', 'none', 'ok'), $w->lastEvent());
    }

    public function testPassesAKeyboardActivationAndATouchTap(): void
    {
        $w = self::world();
        foreach (['keyboard', 'touch'] as $input) {
            $challenge = self::box($w);
            $w->advance(3000);
            $verdict = $w->kelid->verify($this->solveBox($challenge, ['input' => $input] + self::keyboardAnswer()), self::context());
            self::assertTrue($verdict->ok, $input . ' ' . json_encode($w->lastEvent()));
            self::assertSame($input, $verdict->proof?->input);
        }
    }

    public function testAnswersAClickThatCameTooFastWithEscalateNeverWithAPass(): void
    {
        $w = self::world();
        $challenge = self::box($w);
        $w->advance(300);
        self::escalate($w->kelid->verify($this->solveBox($challenge, $this->pointerAnswer(['elapsedMs' => 250])), self::context()));
        self::assertEquals(new KelidEvent('verify', 'none', 'escalate', 'too-fast'), $w->lastEvent());

        // Fast by the server's own clock, whatever the client claims.
        $second = self::box($w);
        $w->advance(100);
        self::escalate($w->kelid->verify($this->solveBox($second, $this->pointerAnswer(['elapsedMs' => 900])), self::context()));
    }

    public function testHonoursAConfiguredMinimum(): void
    {
        $w = new KelidWorld(['powDifficulty' => 100, 'checkbox' => true, 'checkboxMinElapsedMs' => 3000]);
        $challenge = self::box($w);
        $w->advance(2800);
        self::escalate($w->kelid->verify($this->solveBox($challenge, $this->pointerAnswer(['elapsedMs' => 2700])), self::context()));
    }

    public function testAnswersASyntheticStraightLineApproachWithEscalate(): void
    {
        $w = self::world();
        $challenge = self::box($w);
        $w->advance(3000);
        $trace = array_map(static fn($s): array => ['t' => $s->t, 'x' => $s->x, 'y' => 28.0], TraceFixtures::linearScript(8, 140, 20, 25));
        $last = $trace[count($trace) - 1];
        self::escalate($w->kelid->verify($this->solveBox($challenge, $this->pointerAnswer(['trace' => $trace, 'click' => ['x' => $last['x'], 'y' => $last['y']]])), self::context()));
        self::assertSame('escalate', $w->lastEvent()->outcome);
    }

    /** @return iterable<string, array{array<string, mixed>}> */
    public static function doubtfulPointerApproaches(): iterable
    {
        yield 'no trace at all' => [['trace' => null]];
        yield 'too few samples' => [['trace' => 'few']];
        yield 'an approach that does not end at the click' => [['click' => ['x' => 250, 'y' => 40]]];
    }

    /** @param array<string, mixed> $overrides */
    #[DataProvider('doubtfulPointerApproaches')]
    public function testEscalatesADoubtfulPointerApproach(array $overrides): void
    {
        if (($overrides['trace'] ?? null) === 'few') {
            $overrides['trace'] = array_slice(KnownPuzzles::traceBody(TraceFixtures::humanDrag(8, 140, seed: 3, durationMs: 700)), 0, 5);
        }
        $w = self::world();
        $challenge = self::box($w);
        $w->advance(3000);
        self::escalate($w->kelid->verify($this->solveBox($challenge, $this->pointerAnswer($overrides)), self::context()));
    }

    public function testRefusesAReplayedApproachTraceAlsoWhenTheFirstUseOnlyEscalated(): void
    {
        $w = self::world();
        $answer = $this->pointerAnswer();
        $first = self::box($w);
        $w->advance(3000);
        self::assertTrue($w->kelid->verify($this->solveBox($first, $answer), self::context())->ok);
        $second = self::box($w);
        $w->advance(3000);
        self::invalid($w->kelid->verify($this->solveBox($second, $answer), self::context()));
        self::assertEquals(new KelidEvent('verify', 'none', 'trace', 'replayed-trace'), $w->lastEvent());

        $burned = $this->pointerAnswer(['elapsedMs' => 100]);
        $third = self::box($w);
        $w->advance(3000);
        self::escalate($w->kelid->verify($this->solveBox($third, $burned), self::context()));
        $fourth = self::box($w);
        $w->advance(3000);
        self::invalid($w->kelid->verify($this->solveBox($fourth, $burned), self::context()));
        self::assertSame('replayed-trace', $w->lastEvent()->finding);
    }

    public function testAKeyboardOrTouchActivationIsNeverMarkedAsAReplay(): void
    {
        $w = self::world();
        foreach ([1, 2] as $_) {
            $challenge = self::box($w);
            $w->advance(3000);
            self::assertTrue($w->kelid->verify($this->solveBox($challenge, self::keyboardAnswer()), self::context())->ok);
        }
    }

    public function testLetsExactlyOneOfManyInterleavedSubmissionsThrough(): void
    {
        $ref = new stdClass();
        $results = [];
        $solution = [];
        $store = new InterleavingStore(new MemoryStore(), static function () use ($ref, &$results, &$solution): void {
            /** @var Kelid $kelid */
            $kelid = $ref->kelid;
            $results[] = $kelid->verify($solution, self::context());
        });
        $w = new KelidWorld(['checkbox' => true, 'powDifficulty' => 300], $store);
        $ref->kelid = $w->kelid;
        $challenge = self::box($w);
        $w->advance(3000);
        $solution = $this->solveBox($challenge);
        $results[] = $w->kelid->verify($solution, self::context());
        self::assertCount(2, $results);
        self::assertCount(1, array_filter($results, static fn(Verdict $v): bool => $v->ok));
        foreach ($results as $v) {
            if (!$v->ok) {
                self::assertSame(FailureReason::Expired, $v->reason);
            }
        }
    }

    public function testSaysExpiredOnceTheChallengeLapsedAndAOneTimeChallengeCannotBeReused(): void
    {
        $w = self::world();
        $challenge = self::box($w);
        $w->advance(121_000);
        $v = $w->kelid->verify($this->solveBox($challenge), self::context());
        self::assertSame(FailureReason::Expired, $v->reason);
        $used = self::box($w);
        $w->advance(3000);
        $solution = $this->solveBox($used);
        self::assertTrue($w->kelid->verify($solution, self::context())->ok);
        self::assertSame(FailureReason::Expired, $w->kelid->verify($solution, self::context())->reason);
    }

    public function testRefusesAWrongProofOfWorkAsInvalid(): void
    {
        $w = self::world();
        $challenge = self::box($w);
        $w->advance(3000);
        $good = $this->solveBox($challenge);
        self::invalid($w->kelid->verify(['powNumber' => $good['powNumber'] === 0 ? 1 : 0] + $good, self::context()));
        self::assertSame('pow', $w->lastEvent()->outcome);
    }

    /** @return iterable<string, array{array<string, mixed>}> */
    public static function impossibleClaims(): iterable
    {
        yield 'outside the box' => [['click' => ['x' => 400, 'y' => 20]]];
        yield 'above the box' => [['click' => ['x' => 20, 'y' => -3]]];
        yield 'left of the box' => [['click' => ['x' => -0.5, 'y' => 20]]];
        yield 'below the box' => [['click' => ['x' => 20, 'y' => 56.5]]];
        yield 'longer than the challenge lives' => [['elapsedMs' => 130_000]];
        yield 'longer than the server saw' => [['elapsedMs' => 60_000]];
        yield 'a puzzle answer for a checkbox' => [['type' => 'slider']];
        yield 'missing click' => [['click' => null]];
        yield 'missing box' => [['box' => null]];
        yield 'missing elapsed' => [['elapsedMs' => null]];
        yield 'missing input' => [['input' => null]];
    }

    /** @param array<string, mixed> $overrides */
    #[DataProvider('impossibleClaims')]
    public function testRefusesImpossibleClaimsAsInvalid(array $overrides): void
    {
        $w = self::world();
        $challenge = self::box($w);
        $w->advance(3000);
        self::invalid($w->kelid->verify($this->solveBox($challenge, $this->pointerAnswer(), $overrides), self::context()));
        self::assertContains($w->lastEvent()->outcome, ['wrong', 'malformed']);
    }

    public function testTheClickMayTouchTheBoxEdgesAndTheViewTimeMayExceedTheServersByTheSlack(): void
    {
        $w = self::world();
        $challenge = self::box($w);
        $w->advance(3000);
        // 300 x 56 box, click on the bottom-right corner; the client claims 1000 ms more than the server saw.
        // A keyboard activation, so there is no approach trace to match against the click.
        $answer = ['click' => ['x' => 300, 'y' => 56], 'elapsedMs' => 4000] + self::keyboardAnswer();
        self::assertTrue($w->kelid->verify($this->solveBox($challenge, $answer), self::context())->ok, json_encode($w->lastEvent()));
        $second = self::box($w);
        $w->advance(3000);
        self::assertFalse($w->kelid->verify($this->solveBox($second, $answer, ['elapsedMs' => 4001]), self::context())->ok);
    }

    public function testACheckboxSolutionNeverSatisfiesAPuzzleRequirementButAPuzzleSatisfiesACheckboxOne(): void
    {
        $w = self::world();
        $box = self::box($w);
        $w->advance(3000);
        self::invalid($w->kelid->verify($this->solveBox($box), new VerifyContext('login', required: Level::Captcha)));
        self::assertSame('level', $w->lastEvent()->outcome);
        $box2 = self::box($w);
        self::assertFalse($w->kelid->verify($this->solveBox($box2), new VerifyContext('login'))->ok);

        $puzzle = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Slider));
        $w->advance(3000);
        $verdict = $w->kelid->verify($w->solver->solve($puzzle), self::context());
        self::assertTrue($verdict->ok);
        self::assertSame(Level::Captcha, $verdict->proof?->level);
        self::assertNull($verdict->proof?->input);
    }

    public function testASolutionForAnotherActionOrBindingIsExpiredNeverJudged(): void
    {
        $w = self::world();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', bindTo: 'dev:a', level: Level::Checkbox));
        $w->advance(3000);
        $v = $w->kelid->verify($this->solveBox($challenge), self::context('dev:b'));
        self::assertFalse($v->ok);
        self::assertSame(FailureReason::Expired, $v->reason);
        self::assertSame('mismatch', $w->lastEvent()->outcome);
    }

    public function testEscalatesWhenTheSoftContextChangedOnlyForKnownParts(): void
    {
        $w = self::world();
        $check = function (?array $soft, array $issued = ['net-a', 'agent-a']) use ($w): Verdict {
            $challenge = $w->kelid->challenge(new ChallengeRequest('login', level: Level::Checkbox, softContext: $issued));
            $w->advance(3000);

            return $w->kelid->verify($this->solveBox($challenge), self::context(null, $soft));
        };
        self::assertTrue($check(['net-a', 'agent-a'])->ok);
        self::escalate($check(['net-b', 'agent-a']));
        self::assertEquals(new KelidEvent('verify', 'none', 'escalate', 'context'), $w->lastEvent());
        self::escalate($check(['net-a', 'agent-b']));
        self::escalate($check(null));
        self::escalate($check(['net-a']));
        // An unknown part ("") at issue is not compared; a known one must match.
        self::assertTrue($check(['x', 'agent-a'], ['', 'agent-a'])->ok);
        self::assertTrue($check([], ['', ''])->ok);
        self::escalate($check(['x', 'other'], ['', 'agent-a']));
        // Only the first eight parts are kept.
        $many = array_map(static fn(int $i): string => 'p' . $i, range(1, 10));
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', level: Level::Checkbox, softContext: $many));
        $record = json_decode((string) $w->store->get('challenge:' . $challenge->id), true, 32, JSON_THROW_ON_ERROR);
        self::assertCount(8, $record['soft']);
        self::assertSame(substr(hash('sha256', 'soft.p1'), 0, 32), $record['soft'][0]);
    }

    public function testASoftContextOnANonCheckboxChallengeIsIgnored(): void
    {
        $w = self::world();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate, softContext: ['a']));
        $record = json_decode((string) $w->store->get('challenge:' . $challenge->id), true, 32, JSON_THROW_ON_ERROR);
        self::assertNull($record['soft']);
    }

    public function testAPayloadThatFailsParsingDoesNotConsumeTheChallenge(): void
    {
        $w = self::world();
        $challenge = self::box($w);
        $w->advance(3000);
        $broken = $this->solveBox($challenge, $this->pointerAnswer(), ['click' => ['x' => NAN, 'y' => 1]]);
        self::invalid($w->kelid->verify($broken, self::context()));
        self::assertEquals(new KelidEvent('verify', 'none', 'malformed'), $w->lastEvent());
        self::assertTrue($w->kelid->verify($this->solveBox($challenge), self::context())->ok);
    }

    public function testAPowLevelChallengeVerifiedUnderACheckboxRequirementPasses(): void
    {
        $w = self::world();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', level: Level::Pow));
        $w->advance(1);
        // Pow ranks below checkbox: refused as a level mismatch.
        self::invalid($w->kelid->verify($this->solveBox($challenge, []), self::context()));
        self::assertSame('level', $w->lastEvent()->outcome);
    }
}
