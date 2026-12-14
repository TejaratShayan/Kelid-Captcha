<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Gate;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\FailureReason;
use TejaratShayan\Kelid\Challenge\IssuedChallenge;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Gate\GateChallengeRequest;
use TejaratShayan\Kelid\Gate\GateErrorCode;
use TejaratShayan\Kelid\Gate\GateException;
use TejaratShayan\Kelid\Gate\GateRequest;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Risk\RiskOutcome;
use TejaratShayan\Kelid\Tests\Support\GateWorld;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;
use TejaratShayan\Kelid\Tests\Support\TraceFixtures;

/** The checkbox level of the gate (a port of the gate parts of test/checkbox.test.ts). */
final class CheckboxGateTest extends TestCase
{
    private int $seed = 100;

    /**
     * What a person who moved the mouse to the box and clicked it sends (a fresh trace every time).
     *
     * @param array<string, mixed> $overrides
     *
     * @return array<string, mixed>
     */
    private function pointerAnswer(array $overrides = []): array
    {
        ++$this->seed;
        $trace = KnownPuzzles::traceBody(TraceFixtures::humanDrag(8, 140, seed: $this->seed, durationMs: 700, fromY: 28, toY: 28));
        $last = $trace[array_key_last($trace)];

        return $overrides + ['type' => 'checkbox', 'input' => 'pointer', 'click' => ['x' => $last['x'], 'y' => $last['y']], 'box' => ['width' => 300, 'height' => 56], 'elapsedMs' => 2500, 'trace' => $trace];
    }

    /** @return array<string, mixed> */
    private function keyboardAnswer(): array
    {
        return ['type' => 'checkbox', 'input' => 'keyboard', 'click' => ['x' => 150, 'y' => 28], 'box' => ['width' => 300, 'height' => 56], 'elapsedMs' => 2500];
    }

    /**
     * @param array<string, mixed>|null $answer
     * @param array<string, mixed> $overrides
     *
     * @return array<string, mixed>
     */
    private function solveCheckbox(IssuedChallenge $challenge, ?array $answer = null, array $overrides = []): array
    {
        return $overrides + ['id' => $challenge->id, 'powNumber' => KnownPuzzles::powNumber($challenge)] + ($answer ?? $this->pointerAnswer());
    }

    private function request(?Level $minLevel = null, ?ClientSignals $signals = null, ?string $userAgent = GateWorld::BROWSER, ?RiskKeys $keys = null): GateRequest
    {
        return GateWorld::request(keys: $keys, signals: $signals, userAgent: $userAgent, minLevel: $minLevel);
    }

    /** A score of 55: in the checkbox band (45 to 59) with the defaults. */
    private function elevated(string $device = 'dev-alice'): ClientSignals
    {
        return new ClientSignals(deviceId: $device, fillTimeMs: 100);
    }

    public function testMinLevelCheckboxPassesAHumanPointerClickWithoutAnyClearance(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        $required = $w->refusal($req);
        self::assertSame(Level::Checkbox, $required->level);
        self::assertNull($required->reason);

        $challenge = $w->challengeFor($req, Level::Checkbox);
        self::assertSame(Level::Checkbox, $challenge->level);
        $w->advance(3000);
        $result = $w->gate->enforce(GateWorld::withSolution($req, $this->solveCheckbox($challenge)));
        self::assertSame(RiskLevel::Checkbox, $result->level);
        self::assertFalse($result->cleared);

        // A checkbox earned no clearance, and a checkbox pass is not a puzzle pass.
        $strict = $this->request(Level::Captcha);
        self::assertSame(Level::Captcha, $w->refusal($strict)->level);
        $again = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        $wrongLevel = $w->refusal(GateWorld::withSolution($strict, $this->solveCheckbox($again)));
        self::assertSame(Level::Captcha, $wrongLevel->level);
        self::assertSame(FailureReason::Invalid, $wrongLevel->reason);
    }

    public function testAKeyboardPassAtLowRiskIsAccepted(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        $challenge = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        self::assertSame(RiskLevel::Checkbox, $w->gate->enforce(GateWorld::withSolution($req, $this->solveCheckbox($challenge, $this->keyboardAnswer())))->level);
    }

    public function testTheCheckboxIsAskedInTheScoreBandBelowThePuzzleAndAbovePow(): void
    {
        $w = new GateWorld(checkbox: true);
        self::assertSame(Level::Checkbox, $w->refusal($this->request(signals: $this->elevated()))->level);
        // 25 (fast fill) alone is below the pow band.
        self::assertSame(RiskLevel::Allow, $w->gate->enforce($this->request(signals: new ClientSignals(deviceId: 'dev-x', fillTimeMs: 100, jsOk: true)))->level);
        // 30 (no js) is the pow band.
        self::assertSame(Level::Pow, $w->refusal($this->request(signals: new ClientSignals(deviceId: 'dev-y', fillTimeMs: 4000)))->level);
        // 60 (untrusted) is the puzzle band.
        self::assertSame(Level::Captcha, $w->refusal($this->request(signals: new ClientSignals(deviceId: 'dev-z', fillTimeMs: 4000, untrusted: true, jsOk: true)))->level);
    }

    public function testWithoutTheCheckboxTheOldBehaviourHolds(): void
    {
        $w = new GateWorld(checkbox: false);
        self::assertSame(Level::Pow, $w->refusal($this->request(signals: $this->elevated()))->level);
        self::assertSame(Level::Captcha, $w->refusal($this->request(Level::Checkbox))->level);
    }

    public function testATooFastClickAnswersThePuzzleLevelWithNoReasonAndNoFailureCounted(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        $challenge = $w->challengeFor($req, Level::Checkbox);
        $w->advance(200);
        $error = $w->refusal(GateWorld::withSolution($req, $this->solveCheckbox($challenge, $this->pointerAnswer(['elapsedMs' => 150]))));
        self::assertSame(403, $error->status);
        self::assertSame(['error' => 'challenge_required', 'level' => 'captcha', 'action' => 'login'], $error->body());
        self::assertSame(0, $w->risk->failuresSince($req->keys, null, 0));
    }

    public function testASyntheticApproachEscalatesAndThePuzzleThenSatisfiesTheCheckboxRequirement(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        $trace = KnownPuzzles::traceBody(TraceFixtures::mapSamples(TraceFixtures::linearScript(8, 140, 20, 25), static fn($s) => $s));
        foreach ($trace as $i => $sample) {
            $trace[$i]['y'] = 28.0;
        }
        $last = $trace[array_key_last($trace)];
        $challenge = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        $error = $w->refusal(GateWorld::withSolution($req, $this->solveCheckbox($challenge, $this->pointerAnswer(['trace' => $trace, 'click' => ['x' => $last['x'], 'y' => $last['y']]]))));
        self::assertSame(Level::Captcha, $error->level);
        self::assertNull($error->reason);

        $puzzle = $w->challengeFor($req, Level::Captcha);
        $w->advance(5000);
        self::assertSame(RiskLevel::Checkbox, $w->gate->enforce(GateWorld::withSolution($req, $w->solver->solve($puzzle)))->level);
    }

    public function testAnUnobservedPassIsNotEnoughWhileTheScoreIsHigh(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(signals: $this->elevated());
        $challenge = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        self::assertSame(Level::Captcha, $w->refusal(GateWorld::withSolution($req, $this->solveCheckbox($challenge, $this->keyboardAnswer())))->level);
        $pointer = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        self::assertSame(RiskLevel::Checkbox, $w->gate->enforce(GateWorld::withSolution($req, $this->solveCheckbox($pointer)))->level);
    }

    public function testDoubtfulClientSignalsEscalateAValidCheckbox(): void
    {
        $cases = [
            'untrusted' => [['signals' => ['untrusted' => 5]], new ClientSignals(deviceId: 'dev-alice', fillTimeMs: 4000, untrusted: true, jsOk: true)],
            'webdriver' => [[], new ClientSignals(deviceId: 'dev-alice', fillTimeMs: 4000, webdriver: true, jsOk: true)],
            'tampered' => [['signals' => ['tampered' => 5]], new ClientSignals(deviceId: 'dev-alice', fillTimeMs: 4000, tampered: true, jsOk: true)],
            'hidden' => [[], new ClientSignals(deviceId: 'dev-bob', fillTimeMs: 4000, hidden: true, jsOk: true)],
        ];
        foreach ($cases as $name => [$risk, $signals]) {
            $w = new GateWorld(checkbox: true, risk: $risk);
            $req = $this->request(Level::Checkbox, $signals);
            $challenge = $w->challengeFor($req, Level::Checkbox);
            $w->advance(3000);
            self::assertSame(Level::Captcha, $w->refusal(GateWorld::withSolution($req, $this->solveCheckbox($challenge)))->level, $name);
        }
    }

    public function testItEscalatesWhileTheDeploymentIsUnderAttack(): void
    {
        $w = new GateWorld(checkbox: true, risk: ['attackMode' => ['failuresThreshold' => 2, 'scoreBoost' => 1]]);
        $req = $this->request(Level::Checkbox);
        $challenge = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        $solution = $this->solveCheckbox($challenge);
        foreach (['198.51.100.1', '198.51.100.2'] as $ip) {
            $w->risk->recordOutcome('login', new RiskKeys($ip, $ip), RiskOutcome::Failure);
        }
        self::assertSame(['error' => 'challenge_required', 'level' => 'captcha', 'action' => 'login'], $w->refusal(GateWorld::withSolution($req, $solution))->body());
    }

    public function testItEscalatesWhenTheNetworkOrTheUserAgentChangedButNotForANeighbourAddress(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        $run = function (?GateRequest $over = null) use ($w, $req): void {
            $challenge = $w->challengeFor($req, Level::Checkbox);
            $w->advance(3000);
            $w->gate->enforce(GateWorld::withSolution($over ?? $req, $this->solveCheckbox($challenge)));
        };
        $run($this->request(Level::Checkbox, null, GateWorld::BROWSER, new RiskKeys('203.0.113.200', 'alice', 'alice')));
        foreach ([
            'user agent' => $this->request(Level::Checkbox, null, GateWorld::OTHER_BROWSER),
            'network' => $this->request(Level::Checkbox, null, GateWorld::BROWSER, new RiskKeys('198.51.100.5', 'alice', 'alice')),
        ] as $name => $over) {
            try {
                $run($over);
                self::fail("a changed {$name} must escalate");
            } catch (GateException $error) {
                self::assertSame(Level::Captcha, $error->level, $name);
            }
        }
    }

    public function testAfterThreeEscalationsACheckboxRequestIsAPuzzleStraightAway(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        for ($i = 0; $i < 3; ++$i) {
            $challenge = $w->challengeFor($req, Level::Checkbox);
            self::assertSame(Level::Checkbox, $challenge->level);
            $w->advance(300);
            self::assertSame(Level::Captcha, $w->refusal(GateWorld::withSolution($req, $this->solveCheckbox($challenge, $this->pointerAnswer(['elapsedMs' => 100]))))->level);
        }
        $direct = $w->challengeFor($req, Level::Checkbox);
        self::assertSame(Level::Captcha, $direct->level);
        self::assertNotNull($direct->type);
        // The gate no longer even asks for a checkbox, and the puzzle still satisfies the requirement.
        self::assertSame(Level::Captcha, $w->refusal($req)->level);
        $w->advance(5000);
        self::assertSame(RiskLevel::Checkbox, $w->gate->enforce(GateWorld::withSolution($req, $w->solver->solve($direct)))->level);
        // Another device on the same address is limited by the address.
        self::assertSame(Level::Captcha, $w->challengeFor($this->request(signals: new ClientSignals(deviceId: 'dev-bob', jsOk: true)), Level::Checkbox)->level);
        // The window passes.
        $w->advance(16 * 60_000);
        self::assertSame(Level::Checkbox, $w->challengeFor($req, Level::Checkbox)->level);
    }

    public function testAStoreErrorWhileCountingEscalationsErrsTowardsThePuzzle(): void
    {
        $w = new GateWorld(checkbox: true, limits: false);
        $w->store->down = true;
        try {
            $w->gate->challenge(new GateChallengeRequest('login', '1.2.3.4', level: Level::Checkbox));
            self::fail('the store is down: issuing fails');
        } catch (GateException $error) {
            self::assertSame(GateErrorCode::Unavailable, $error->errorCode);
        }
        self::assertNotSame([], $w->errors);
    }

    public function testABadProofOfWorkAndAReplayAreFailuresAnExpiredOneIsNot(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        $bad = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        $good = $this->solveCheckbox($bad);
        $powNumber = $good['powNumber'];
        self::assertIsInt($powNumber);
        $invalid = $w->refusal(GateWorld::withSolution($req, ['powNumber' => $powNumber === 0 ? 1 : 0] + $good));
        self::assertSame(Level::Checkbox, $invalid->level);
        self::assertSame(FailureReason::Invalid, $invalid->reason);
        self::assertSame(1, $w->risk->failuresSince($req->keys, null, 0));

        $stale = $w->challengeFor($req, Level::Checkbox);
        $w->advance(200_000);
        self::assertSame(FailureReason::Expired, $w->refusal(GateWorld::withSolution($req, $this->solveCheckbox($stale)))->reason);
        self::assertSame(1, $w->risk->failuresSince($req->keys, null, 0));

        $answer = $this->pointerAnswer();
        $first = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        $w->gate->enforce(GateWorld::withSolution($req, $this->solveCheckbox($first, $answer)));
        $replayed = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        self::assertSame(FailureReason::Invalid, $w->refusal(GateWorld::withSolution($req, $this->solveCheckbox($replayed, $answer)))->reason);
        self::assertSame(2, $w->risk->failuresSince($req->keys, null, 0));
    }

    public function testOfManyRepeatedSubmissionsExactlyOnePasses(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        $challenge = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        $submission = GateWorld::withSolution($req, $this->solveCheckbox($challenge));
        $passed = 0;
        for ($i = 0; $i < 15; ++$i) {
            try {
                $w->gate->enforce($submission);
                ++$passed;
            } catch (GateException) {
            }
        }
        self::assertSame(1, $passed);
    }

    public function testMalformedPayloadsAreAPlainInvalid(): void
    {
        $payloads = [
            [], null, 'x', ['id' => str_repeat('a', 32), 'powNumber' => NAN],
            ['id' => str_repeat('a', 32), 'powNumber' => 0, 'click' => ['x' => NAN, 'y' => 1]],
            ['id' => str_repeat('a', 32), 'powNumber' => 0, 'trace' => array_fill(0, 5000, ['t' => 1, 'x' => 1, 'y' => 1])],
        ];
        foreach ($payloads as $index => $payload) {
            // A fresh world each time: repeated failures would end in a block.
            $w = new GateWorld(checkbox: true);
            self::assertSame(FailureReason::Invalid, $w->refusal(GateWorld::withSolution($this->request(Level::Checkbox), $payload))->reason, "payload {$index}");
        }
    }

    public function testTheProofOfWorkOfACheckboxGrowsWithTheFailuresOfTheClient(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        self::assertSame(300, $w->challengeFor($req, Level::Checkbox)->pow['maxNumber'] ?? null);
        for ($i = 0; $i < 4; ++$i) {
            $w->gate->recordOutcome($req, RiskOutcome::Failure);
        }
        self::assertGreaterThan(300, $w->challengeFor($req, Level::Checkbox)->pow['maxNumber'] ?? 0);
    }

    public function testAClearanceFromASolvedPuzzleWaivesTheCheckboxAndNothingElseDoes(): void
    {
        $w = new GateWorld(checkbox: true);
        $puzzleReq = $this->request(Level::Captcha);
        $puzzle = $w->challengeFor($puzzleReq, Level::Captcha);
        $w->advance(5000);
        self::assertFalse($w->gate->enforce(GateWorld::withSolution($puzzleReq, $w->solver->solve($puzzle)))->cleared);
        $result = $w->gate->enforce($this->request(Level::Checkbox));
        self::assertSame(RiskLevel::Checkbox, $result->level);
        self::assertTrue($result->cleared);
    }

    public function testASolutionForAnotherActionOrDeviceIsExpiredNeverJudged(): void
    {
        $w = new GateWorld(checkbox: true);
        $req = $this->request(Level::Checkbox);
        $challenge = $w->challengeFor($req, Level::Checkbox);
        $w->advance(3000);
        $otherAction = GateWorld::withSolution(GateWorld::request(action: 'signup', minLevel: Level::Checkbox), $this->solveCheckbox($challenge));
        self::assertSame(FailureReason::Expired, $w->refusal($otherAction)->reason);
        self::assertSame(0, $w->risk->failuresSince($req->keys, null, 0));
    }
}
