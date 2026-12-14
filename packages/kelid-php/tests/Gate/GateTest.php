<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Gate;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\FailureReason;
use TejaratShayan\Kelid\Challenge\IssuedChallenge;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Clearance\Clearance;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Gate\ChallengeLimits;
use TejaratShayan\Kelid\Gate\Gate;
use TejaratShayan\Kelid\Gate\GateChallengeRequest;
use TejaratShayan\Kelid\Gate\GateErrorCode;
use TejaratShayan\Kelid\Gate\GateException;
use TejaratShayan\Kelid\Gate\GateRequest;
use TejaratShayan\Kelid\Gate\NoSolution;
use TejaratShayan\Kelid\Pow\ProofOfWork;
use TejaratShayan\Kelid\RateLimit\RateLimitRule;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\RiskContext;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Risk\RiskOutcome;
use TejaratShayan\Kelid\Tests\Support\GateWorld;

/** Behaviour of the gate (a port of test/gate.test.ts and the gate parts of security-hardening.test.ts). */
final class GateTest extends TestCase
{
    private const WRONG = ['x' => 1, 'y' => 1, 'angle' => 1, 'scale' => 0.01, 'taps' => []];

    public function testANormalUserPassesWithoutFrictionAndATypoCostsNothing(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request();
        self::assertSame(RiskLevel::Allow, $w->gate->enforce($req)->level);
        $w->gate->recordOutcome($req, RiskOutcome::Success);
        $w->advance(60_000);
        self::assertSame(RiskLevel::Allow, $w->gate->enforce($req)->level);
        $w->gate->recordOutcome($req, RiskOutcome::Failure);
        $w->advance(60_000);
        self::assertSame(RiskLevel::Allow, $w->gate->enforce($req)->level);
    }

    public function testRepeatedFailuresEscalateFromAllowToPowToCaptchaAndAPuzzleLetsThemContinue(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request();
        for ($i = 0; $i < 2; ++$i) {
            self::assertSame(RiskLevel::Allow, $w->gate->enforce($req)->level);
            $w->gate->recordOutcome($req, RiskOutcome::Failure);
            $w->advance(20_000);
        }
        $third = $w->refusal($req);
        self::assertSame(403, $third->status);
        self::assertSame(Level::Pow, $third->level);
        self::assertSame('login', $third->action);
        self::assertNull($third->reason);

        $powSolution = $w->solved($req, Level::Pow);
        self::assertSame(RiskLevel::Pow, $w->gate->enforce(GateWorld::withSolution($req, $powSolution))->level);
        $w->gate->recordOutcome($req, RiskOutcome::Failure);
        $w->advance(20_000);

        self::assertSame(Level::Captcha, $w->refusal($req)->level);
        $puzzle = $w->solved($req);
        self::assertSame(RiskLevel::Captcha, $w->gate->enforce(GateWorld::withSolution($req, $puzzle))->level);
    }

    public function testAWrongAnswerSaysInvalidAndALapsedOneSaysExpired(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request(minLevel: Level::Captcha);
        $wrong = $w->solved($req);
        $bad = $w->refusal(GateWorld::withSolution($req, self::WRONG + $wrong));
        self::assertSame(Level::Captcha, $bad->level);
        self::assertSame(FailureReason::Invalid, $bad->reason);

        $stale = $w->solved($req);
        $w->advance(200_000);
        self::assertSame(FailureReason::Expired, $w->refusal(GateWorld::withSolution($req, $stale))->reason);
    }

    public function testExpiredAnswersNeverCountAsFailuresButWrongOnesBoundTheGuesser(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request(minLevel: Level::Captcha);
        for ($i = 0; $i < 6; ++$i) {
            $stale = $w->solved($req);
            $w->advance(200_000);
            self::assertSame(FailureReason::Expired, $w->refusal(GateWorld::withSolution($req, $stale))->reason);
        }
        self::assertSame(0, $w->risk->failuresSince($req->keys, null, 0));

        $blocked = false;
        for ($i = 0; $i < 6 && !$blocked; ++$i) {
            $wrong = $w->solved($req);
            $blocked = $w->refusal(GateWorld::withSolution($req, self::WRONG + $wrong))->errorCode === GateErrorCode::Blocked;
        }
        self::assertTrue($blocked);
        self::assertGreaterThan(0, $w->risk->failuresSince($req->keys, null, 0));
    }

    public function testOneSolutionLetsExactlyOneOfManyRepeatedSubmissionsThrough(): void
    {
        $w = new GateWorld(clearance: false);
        $req = GateWorld::request(minLevel: Level::Captcha);
        $submission = GateWorld::withSolution($req, $w->solved($req));
        $passed = 0;
        $reasons = [];
        for ($i = 0; $i < 20; ++$i) {
            try {
                $w->gate->enforce($submission);
                ++$passed;
            } catch (GateException $error) {
                $reasons[] = $error->reason;
            }
        }
        self::assertSame(1, $passed);
        self::assertSame([FailureReason::Expired], array_values(array_unique($reasons, SORT_REGULAR)));
    }

    public function testManyAccountsFromOneAddressAreBlockedWellBeforeTheySucceed(): void
    {
        $w = new GateWorld();
        $blockedAt = -1;
        for ($i = 0; $i < 40; ++$i) {
            $req = GateWorld::request(
                keys: new RiskKeys('198.51.100.9', "user{$i}", "user{$i}"),
                signals: new ClientSignals(deviceId: 'stuffer', fillTimeMs: 3000, jsOk: true),
            );
            try {
                $w->gate->enforce($req);
            } catch (GateException $error) {
                if ($error->errorCode === GateErrorCode::Blocked) {
                    $blockedAt = $i;
                    break;
                }
            }
            $w->gate->recordOutcome($req, RiskOutcome::Failure);
            $w->advance(2_000);
        }
        self::assertGreaterThan(0, $blockedAt);
        self::assertLessThan(10, $blockedAt);
    }

    public function testTheBlockAnswers429WithRetryAfterAndRelaxesAsTheWindowPasses(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request();
        for ($i = 0; $i < 6; ++$i) {
            $w->gate->recordOutcome($req, RiskOutcome::Failure);
        }
        $blocked = $w->refusal($req);
        self::assertSame(GateErrorCode::Blocked, $blocked->errorCode);
        self::assertSame(429, $blocked->status);
        self::assertSame(['Retry-After' => '300'], $blocked->headers());
        self::assertSame(['error' => 'blocked', 'retryAfterSeconds' => 300], $blocked->body());
        $w->advance(16 * 60_000);
        self::assertContains($w->gate->enforce($req)->level, [RiskLevel::Allow, RiskLevel::Pow]);
    }

    public function testAPlainHttpBotMustSolveAPuzzleAtOnceAndIsBlockedWhenItKeepsFailing(): void
    {
        $w = new GateWorld();
        $bot = GateWorld::request(keys: new RiskKeys('203.0.113.50', 'a', 'a'), userAgent: 'curl/8.4.0', withoutSignals: true);
        self::assertSame(Level::Captcha, $w->refusal($bot)->level);
        for ($i = 0; $i < 3; ++$i) {
            $w->gate->recordOutcome($bot, RiskOutcome::Failure);
        }
        self::assertSame(GateErrorCode::Blocked, $w->refusal($bot)->errorCode);
    }

    public function testAScriptThatSolvesThePuzzleGetsNoClearance(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request(signals: new ClientSignals(deviceId: 'bot', fillTimeMs: 50, webdriver: true, jsOk: true));
        self::assertSame(Level::Captcha, $w->refusal($req)->level);
        $passed = $w->gate->enforce(GateWorld::withSolution($req, $w->solved($req)));
        self::assertSame(RiskLevel::Captcha, $passed->level);
        self::assertContains($w->refusal($req)->errorCode, [GateErrorCode::ChallengeRequired, GateErrorCode::Blocked]);
    }

    public function testASuccessfulSignInForgetsTheAccountFailures(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request();
        for ($i = 0; $i < 3; ++$i) {
            $w->gate->recordOutcome($req, RiskOutcome::Failure);
        }
        $context = new RiskContext($req->signals, GateWorld::BROWSER);
        $before = $w->risk->assess('login', $req->keys, $context);
        self::assertContains('accountFailures15m', $before->reasons);
        $w->gate->recordOutcome($req, RiskOutcome::Success);
        $after = $w->risk->assess('login', $req->keys, $context);
        self::assertNotContains('accountFailures15m', $after->reasons);
        self::assertLessThan($before->score, $after->score);
    }

    public function testASolvedPuzzleClearsFollowingCheapActionsUntilFailuresPileUp(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request(minLevel: Level::Captcha);
        $first = $w->gate->enforce(GateWorld::withSolution($req, $w->solved($req)));
        self::assertFalse($first->cleared);
        $next = $w->gate->enforce($req);
        self::assertTrue($next->cleared);
        self::assertSame(RiskLevel::Captcha, $next->level);
        for ($i = 0; $i < 3; ++$i) {
            $w->gate->recordOutcome($req, RiskOutcome::Failure);
        }
        self::assertContains($w->refusal($req)->errorCode, [GateErrorCode::ChallengeRequired, GateErrorCode::Blocked]);
    }

    public function testTheClearanceCoversOnlyABudgetOfCostlyActionsThenAsksAgain(): void
    {
        $w = new GateWorld(budget: 3);
        $sms = GateWorld::request(action: 'send-sms', cost: 1, minLevel: Level::Captcha);
        self::assertSame(Level::Captcha, $w->refusal($sms)->level);
        self::assertFalse($w->gate->enforce(GateWorld::withSolution($sms, $w->solved($sms)))->cleared);
        self::assertTrue($w->gate->enforce($sms)->cleared);
        self::assertTrue($w->gate->enforce($sms)->cleared);
        self::assertSame(Level::Captcha, $w->refusal($sms)->level);
        self::assertSame(RiskLevel::Captcha, $w->gate->enforce(GateWorld::withSolution($sms, $w->solved($sms)))->level);
        self::assertTrue($w->gate->enforce($sms)->cleared);
    }

    public function testOfManyRepeatedCostlySendsExactlyTheBudgetPasses(): void
    {
        $w = new GateWorld(budget: 3);
        $sms = GateWorld::request(action: 'send-sms', cost: 1, minLevel: Level::Captcha);
        $w->gate->enforce(GateWorld::withSolution($sms, $w->solved($sms)));
        $passed = 0;
        for ($i = 0; $i < 10; ++$i) {
            try {
                $w->gate->enforce($sms);
                ++$passed;
            } catch (GateException) {
            }
        }
        self::assertSame(2, $passed);
    }

    public function testCheapActionsDoNotSpendTheBudget(): void
    {
        $w = new GateWorld(budget: 1);
        $req = GateWorld::request(minLevel: Level::Captcha);
        $w->gate->enforce(GateWorld::withSolution($req, $w->solved($req)));
        for ($i = 0; $i < 5; ++$i) {
            self::assertTrue($w->gate->enforce($req)->cleared);
        }
    }

    public function testANonFiniteOrHugeCostNeverPassesForFree(): void
    {
        foreach ([NAN, INF, 1e12] as $cost) {
            $w = new GateWorld();
            $sms = GateWorld::request(action: 'sms', cost: 1, minLevel: Level::Captcha);
            $w->gate->enforce(GateWorld::withSolution($sms, $w->solved($sms)));
            $started = microtime(true);
            try {
                $w->gate->enforce(new GateRequest($sms->action, $sms->keys, $sms->signals, $sms->userAgent, NoSolution::Absent, $cost, $sms->minLevel));
                self::fail('a hostile cost must not be cleared');
            } catch (GateException $error) {
                self::assertSame(GateErrorCode::ChallengeRequired, $error->errorCode);
            }
            self::assertLessThan(0.5, microtime(true) - $started);
        }
    }

    public function testABlockRevokesTheClearance(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request(minLevel: Level::Captcha);
        $w->gate->enforce(GateWorld::withSolution($req, $w->solved($req)));
        for ($i = 0; $i < 7; ++$i) {
            $w->gate->recordOutcome($req, RiskOutcome::Failure);
        }
        self::assertSame(GateErrorCode::Blocked, $w->refusal($req)->errorCode);
        $w->advance(20 * 60_000);
        self::assertSame(GateErrorCode::ChallengeRequired, $w->refusal($req)->errorCode);
    }

    public function testChallengeIssuanceIsRateLimitedPerAddressAndPerDeviceWithRetryAfter(): void
    {
        $w = new GateWorld();
        $ask = static fn(GateWorld $w, string $ip, ?string $device = null) => $w->gate->challenge(new GateChallengeRequest('login', $ip, $device));
        for ($i = 0; $i < 20; ++$i) {
            $ask($w, '203.0.113.1');
        }
        try {
            $ask($w, '203.0.113.1');
            self::fail('the 21st challenge must be refused');
        } catch (GateException $error) {
            self::assertSame(GateErrorCode::RateLimited, $error->errorCode);
            self::assertSame(429, $error->status);
            self::assertGreaterThan(0, $error->retryAfterSeconds);
            self::assertSame(['Retry-After' => (string) $error->retryAfterSeconds], $error->headers());
        }
        $ask($w, '203.0.113.2');
        for ($i = 0; $i < 20; ++$i) {
            $ask($w, "198.51.{$i}.1", 'harvester');
        }
        try {
            $ask($w, '198.51.99.1', 'harvester');
            self::fail('the same device from many addresses must be refused');
        } catch (GateException $error) {
            self::assertSame(GateErrorCode::RateLimited, $error->errorCode);
        }
        $w->advance(61_000);
        $ask($w, '203.0.113.1');
    }

    public function testThePrefixLimitCountsAWholeNetworkTogether(): void
    {
        $w = new GateWorld(limits: new ChallengeLimits(perIpPrefix: new RateLimitRule(4, 30)));
        for ($i = 0; $i < 4; ++$i) {
            $w->gate->challenge(new GateChallengeRequest('login', "203.0.113.{$i}"));
        }
        $this->expectException(GateException::class);
        $w->gate->challenge(new GateChallengeRequest('login', '203.0.113.99'));
    }

    public function testNoChallengeLimitsLeavesIssuanceUnlimited(): void
    {
        $w = new GateWorld(limits: false);
        for ($i = 0; $i < 40; ++$i) {
            $w->gate->challenge(new GateChallengeRequest('login', '203.0.113.1', 'd'));
        }
        self::assertTrue(true);
    }

    public function testTheAccessibleChallengeIsAlwaysRateLimitedAndCostsMoreProofOfWork(): void
    {
        $w = new GateWorld(pow: 100, accessible: true, limits: false);
        $ask = static fn(): IssuedChallenge => $w->gate->challenge(new GateChallengeRequest('login', '203.0.113.70', accessible: true));
        self::assertSame(400, $ask()->pow['maxNumber'] ?? null);
        for ($i = 1; $i < 5; ++$i) {
            $ask();
        }
        try {
            $ask();
            self::fail('the sixth accessible challenge in 15 minutes must be refused');
        } catch (GateException $error) {
            self::assertSame(GateErrorCode::RateLimited, $error->errorCode);
        }
        // A picture puzzle for the same address is still available.
        $w->gate->challenge(new GateChallengeRequest('login', '203.0.113.70'));
        $w->advance(15 * 60_000 + 1000);
        $ask();
    }

    public function testAnAccessibleSolutionGrantsNoClearance(): void
    {
        $w = new GateWorld(accessible: true);
        $req = GateWorld::request(action: 'send-sms', keys: new RiskKeys('198.51.100.50'), cost: 1, minLevel: Level::Captcha);
        $challenge = $w->gate->challenge(new GateChallengeRequest('send-sms', '198.51.100.50', 'dev-alice', accessible: true));
        self::assertTrue($challenge->accessible);
        $stored = json_decode((string) $w->store->get('challenge:' . $challenge->id), true, 16, JSON_THROW_ON_ERROR);
        self::assertIsArray($stored);
        self::assertIsArray($stored['puzzle']);
        $w->advance(2000);
        $solution = ['id' => $challenge->id, 'powNumber' => $challenge->pow === null ? 0 : (ProofOfWork::solve($challenge->pow['salt'], $challenge->pow['challenge'], $challenge->pow['maxNumber']) ?? 0), 'text' => $stored['puzzle']['expected'], 'input' => 'keyboard'];
        $first = $w->gate->enforce(GateWorld::withSolution($req, $solution));
        self::assertSame(RiskLevel::Captcha, $first->level);
        self::assertFalse($first->cleared);
        self::assertSame(Level::Captcha, $w->refusal($req)->level);
    }

    public function testUnderAttackTheProofOfWorkOfANewChallengeIsTripled(): void
    {
        $w = new GateWorld(risk: ['attackMode' => ['failuresThreshold' => 3, 'windowMinutes' => 5, 'scoreBoost' => 30]]);
        self::assertSame(300, $w->gate->challenge(new GateChallengeRequest('login', '198.51.100.77'))->pow['maxNumber'] ?? null);
        for ($i = 0; $i < 3; ++$i) {
            $w->gate->recordOutcome(GateWorld::request(keys: new RiskKeys('198.51.100.' . (80 + $i))), RiskOutcome::Failure);
        }
        self::assertTrue($w->risk->isUnderAttack());
        self::assertSame(900, $w->gate->challenge(new GateChallengeRequest('login', '198.51.100.77'))->pow['maxNumber'] ?? null);
    }

    public function testTheProofOfWorkGrowsWithTheFailuresOfTheAddressUpToEightTimes(): void
    {
        $w = new GateWorld(pow: 100, limits: false);
        self::assertSame(100, $w->gate->challenge(new GateChallengeRequest('login', '203.0.113.30'))->pow['maxNumber'] ?? null);
        for ($i = 0; $i < 4; ++$i) {
            $w->gate->recordOutcome(GateWorld::request(keys: new RiskKeys('203.0.113.30'), signals: new ClientSignals(deviceId: "d{$i}")), RiskOutcome::Failure);
        }
        self::assertSame(400, $w->gate->challenge(new GateChallengeRequest('login', '203.0.113.30'))->pow['maxNumber'] ?? null);
        self::assertSame(100, $w->gate->challenge(new GateChallengeRequest('login', '192.0.2.77'))->pow['maxNumber'] ?? null);
        for ($i = 0; $i < 30; ++$i) {
            $w->gate->recordOutcome(GateWorld::request(keys: new RiskKeys('203.0.113.31'), withoutSignals: true), RiskOutcome::Failure);
        }
        self::assertSame(800, $w->gate->challenge(new GateChallengeRequest('login', '203.0.113.31'))->pow['maxNumber'] ?? null);
    }

    public function testTheScaledWorkNeverExceedsTheAdaptiveMaximumAndAHigherBaseIsNeverLowered(): void
    {
        $w = new GateWorld(pow: 2_000_000, limits: false);
        for ($i = 0; $i < 30; ++$i) {
            $w->gate->recordOutcome(GateWorld::request(keys: new RiskKeys('203.0.113.32'), withoutSignals: true), RiskOutcome::Failure);
        }
        self::assertSame(ProofOfWork::ADAPTIVE_MAX, $w->gate->challenge(new GateChallengeRequest('login', '203.0.113.32'))->pow['maxNumber'] ?? null);
        $high = new GateWorld(pow: 6_000_000, limits: false);
        for ($i = 0; $i < 30; ++$i) {
            $high->gate->recordOutcome(GateWorld::request(keys: new RiskKeys('203.0.113.33'), withoutSignals: true), RiskOutcome::Failure);
        }
        self::assertSame(6_000_000, $high->gate->challenge(new GateChallengeRequest('login', '203.0.113.33'))->pow['maxNumber'] ?? null);
    }

    public function testWithoutProofOfWorkThereIsNoInvisibleLevel(): void
    {
        $w = new GateWorld(pow: false);
        $req = GateWorld::request(signals: new ClientSignals(deviceId: 'dev-alice', fillTimeMs: 4000));
        self::assertSame(RiskLevel::Allow, $w->gate->enforce($req)->level);
    }

    public function testAStoreOutageFailsClosedWhenASolutionHasToBeCheckedAndDegradesScoring(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request();
        self::assertSame(RiskLevel::Allow, $w->gate->enforce($req)->level);
        $w->store->down = true;
        $assessed = $w->gate->risk->assess('login', $req->keys, new RiskContext($req->signals, GateWorld::BROWSER));
        self::assertTrue($assessed->degraded);
        self::assertSame(RiskLevel::Pow, $assessed->level);
        self::assertNotSame([], $w->errors);

        $unavailable = $w->refusal(GateWorld::withSolution($req, ['id' => str_repeat('a', 32), 'powNumber' => 1]));
        self::assertSame(GateErrorCode::Unavailable, $unavailable->errorCode);
        self::assertSame(503, $unavailable->status);
        self::assertSame(['error' => 'unavailable', 'retryAfterSeconds' => 5], $unavailable->body());
        self::assertSame(['Retry-After' => '5'], $unavailable->headers());
        // Outcomes are best effort and never throw.
        $w->gate->recordOutcome($req, RiskOutcome::Failure);
        // Issuance: the rate limiter fails safe (denies) while the store is down.
        try {
            $w->gate->challenge(new GateChallengeRequest('login', '1.2.3.4'));
            self::fail('issuance must be refused while the store is down');
        } catch (GateException $error) {
            self::assertSame(GateErrorCode::RateLimited, $error->errorCode);
        }
        $w->store->down = false;
        self::assertSame(RiskLevel::Allow, $w->gate->enforce($req)->level);
    }

    public function testAStoreOutageWhileIssuingWithoutLimitsAnswersUnavailable(): void
    {
        $w = new GateWorld(limits: false);
        $w->store->down = true;
        try {
            $w->gate->challenge(new GateChallengeRequest('login', '1.2.3.4'));
            self::fail('expected unavailable');
        } catch (GateException $error) {
            self::assertSame(GateErrorCode::Unavailable, $error->errorCode);
            self::assertSame(5, $error->retryAfterSeconds);
        }
        self::assertNotSame([], $w->errors);
    }

    public function testRequestingALevelTheConfigurationDoesNotHaveIsAConfigurationErrorNotAGateRefusal(): void
    {
        $w = new GateWorld();
        $this->expectException(ConfigException::class);
        $w->gate->challenge(new GateChallengeRequest('login', '1.2.3.4', level: Level::Checkbox));
    }

    public function testEveryConcurrentFailureIsCountedExactlyOnce(): void
    {
        $w = new GateWorld();
        $req = GateWorld::request();
        for ($i = 0; $i < 60; ++$i) {
            $w->gate->recordOutcome($req, RiskOutcome::Failure);
        }
        self::assertSame(60, $w->risk->failuresSince($req->keys, null, $w->now - 60_000));
    }

    public function testAnEmptyOrNullSolutionIsJudgedAndCountsAsAFailure(): void
    {
        foreach ([null, [], 'x', 5, ['id' => 'a']] as $solution) {
            $w = new GateWorld();
            $req = GateWorld::request(minLevel: Level::Captcha);
            $error = $w->refusal(GateWorld::withSolution($req, $solution));
            self::assertSame(FailureReason::Invalid, $error->reason, json_encode($solution) ?: 'solution');
            self::assertSame(1, $w->risk->failuresSince($req->keys, null, 0));
        }
    }

    public function testTheCheckboxThresholdMustLieBetweenThePowAndCaptchaThresholds(): void
    {
        foreach ([70, 20] as $threshold) {
            try {
                new GateWorld(checkbox: true, risk: ['checkbox' => ['threshold' => $threshold]]);
                self::fail('threshold ' . $threshold . ' must be refused');
            } catch (ConfigException $error) {
                self::assertStringContainsString('checkbox.threshold', $error->getMessage());
            }
        }
        new GateWorld(checkbox: false, risk: ['checkbox' => ['threshold' => 70]]);
        self::assertTrue(true);
    }

    public function testRefusalsCarryOnlyTheLevelAndACoarseReason(): void
    {
        $w = new GateWorld(limits: false);
        $req = GateWorld::request(keys: new RiskKeys('203.0.113.50', 'a'), signals: new ClientSignals(deviceId: 'dev', jsOk: true), minLevel: Level::Captcha);
        $bad = $w->solved($req);
        $error = $w->refusal(GateWorld::withSolution($req, self::WRONG + $bad));
        self::assertSame(['error', 'level', 'action', 'reason'], array_keys($error->body()));
        self::assertSame('invalid', $error->body()['reason']);
        self::assertSame(['Cache-Control' => 'no-store'] + $error->headers(), ['Cache-Control' => 'no-store']);
    }

    public function testExceptionStatusAndBodyShapes(): void
    {
        self::assertSame(403, (new GateException(GateErrorCode::ChallengeRequired, Level::Pow, 'login'))->status);
        self::assertSame(['error' => 'challenge_required', 'level' => 'pow', 'action' => 'login'], (new GateException(GateErrorCode::ChallengeRequired, Level::Pow, 'login'))->body());
        self::assertSame(['error' => 'challenge_required', 'level' => 'captcha', 'action' => 'a', 'reason' => 'expired'], (new GateException(GateErrorCode::ChallengeRequired, Level::Captcha, 'a', FailureReason::Expired))->body());
        self::assertSame(429, (new GateException(GateErrorCode::Blocked, retryAfterSeconds: 300))->status);
        self::assertSame(429, (new GateException(GateErrorCode::RateLimited, retryAfterSeconds: 7))->status);
        self::assertSame(503, (new GateException(GateErrorCode::Unavailable, retryAfterSeconds: 5))->status);
        self::assertSame([], (new GateException(GateErrorCode::RateLimited))->headers());
        self::assertSame(['Retry-After' => '2.5'], (new GateException(GateErrorCode::RateLimited, retryAfterSeconds: 2.5))->headers());
    }

    public function testTheGateReusesTheClearanceAndRiskOfItsParts(): void
    {
        $w = new GateWorld();
        self::assertInstanceOf(Clearance::class, $w->clearance);
        self::assertInstanceOf(Gate::class, $w->gate);
        self::assertSame($w->kelid, $w->gate->kelid);
        self::assertSame($w->risk, $w->gate->risk);
    }
}
