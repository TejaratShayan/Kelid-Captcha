<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Gate;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\KelidProof;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Gate\GateErrorCode;
use TejaratShayan\Kelid\Gate\GateException;
use TejaratShayan\Kelid\Gate\OutOfBandRequest;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Tests\Support\GateWorld;

/** `Gate::passOutOfBand()` (a port of the out-of-band part of test/checkbox.test.ts). */
final class OutOfBandTest extends TestCase
{
    private function oob(GateWorld $w, string $ip = '203.0.113.7', string $account = 'alice', ?string $device = 'dev-alice', string $action = 'login'): KelidProof
    {
        return $w->gate->passOutOfBand(new OutOfBandRequest($action, $ip, $account, $device === null ? null : new ClientSignals(deviceId: $device)));
    }

    public function testItReturnsACheckboxProofAndLetsExactlyOneEnforceThrough(): void
    {
        $w = new GateWorld(checkbox: true);
        $proof = $this->oob($w);
        self::assertSame(Level::Checkbox, $proof->level);
        self::assertSame('login', $proof->action);
        self::assertFalse($proof->accessible);
        self::assertSame('dev:dev-alice', $proof->bindTo);
        self::assertSame($w->now, $proof->verifiedAt);

        $req = GateWorld::request(minLevel: Level::Checkbox);
        $result = $w->gate->enforce($req);
        self::assertSame(RiskLevel::Checkbox, $result->level);
        self::assertFalse($result->cleared);
        // Single use.
        self::assertSame(Level::Checkbox, $w->refusal($req)->level);
    }

    public function testASinglePassIsUsedByExactlyOneOfManyRepeatedRequests(): void
    {
        $w = new GateWorld(checkbox: true);
        $this->oob($w);
        $req = GateWorld::request(minLevel: Level::Checkbox);
        $passed = 0;
        for ($i = 0; $i < 12; ++$i) {
            try {
                $w->gate->enforce($req);
                ++$passed;
            } catch (GateException) {
            }
        }
        self::assertSame(1, $passed);
    }

    public function testItCoversThePowLevelButNeverAPuzzleLevel(): void
    {
        $w = new GateWorld(checkbox: true);
        $this->oob($w);
        self::assertSame(RiskLevel::Pow, $w->gate->enforce(GateWorld::request(signals: new ClientSignals(deviceId: 'dev-alice', fillTimeMs: 4000)))->level);
        $this->oob($w);
        self::assertSame(Level::Captcha, $w->refusal(GateWorld::request(minLevel: Level::Captcha))->level);
        $this->oob($w);
        // 60 points: the puzzle band.
        self::assertSame(Level::Captcha, $w->refusal(GateWorld::request(signals: new ClientSignals(deviceId: 'dev-alice', untrusted: true, jsOk: true)))->level);
    }

    public function testItWorksOnlyForTheSameActionDeviceAndAccount(): void
    {
        $w = new GateWorld(checkbox: true);
        $this->oob($w);
        $base = GateWorld::request(minLevel: Level::Checkbox);
        $others = [
            'action' => GateWorld::request(action: 'signup', minLevel: Level::Checkbox),
            'account' => GateWorld::request(keys: new RiskKeys('203.0.113.7', 'bob', 'bob'), minLevel: Level::Checkbox),
            'no account' => GateWorld::request(keys: new RiskKeys('203.0.113.7'), minLevel: Level::Checkbox),
            'device' => GateWorld::request(signals: new ClientSignals(deviceId: 'dev-mallory', jsOk: true), minLevel: Level::Checkbox),
        ];
        foreach ($others as $name => $request) {
            self::assertSame(Level::Checkbox, $w->refusal($request)->level, $name);
        }
        // The spelling of the account does not matter: the pass is still there for the real one.
        $spelled = GateWorld::request(keys: new RiskKeys('203.0.113.7', ' ALICE ', 'alice'), minLevel: Level::Checkbox);
        self::assertSame(RiskLevel::Checkbox, $w->gate->enforce($spelled)->level);
        self::assertSame(Level::Checkbox, $w->refusal($base)->level);
    }

    public function testWithoutADeviceItBindsToTheAddress(): void
    {
        $w = new GateWorld(checkbox: true);
        $this->oob($w, device: null);
        $base = GateWorld::request(signals: new ClientSignals(fillTimeMs: 4000, jsOk: true), minLevel: Level::Checkbox);
        $elsewhere = GateWorld::request(keys: new RiskKeys('198.51.100.9', 'alice', 'alice'), signals: new ClientSignals(fillTimeMs: 4000, jsOk: true), minLevel: Level::Checkbox);
        self::assertSame(Level::Checkbox, $w->refusal($elsewhere)->level);
        self::assertSame(RiskLevel::Checkbox, $w->gate->enforce($base)->level);
    }

    public function testAnUnusedPassExpiresAfterAFewMinutes(): void
    {
        $w = new GateWorld(checkbox: true);
        $this->oob($w);
        $w->advance(6 * 60_000);
        self::assertSame(Level::Checkbox, $w->refusal(GateWorld::request(minLevel: Level::Checkbox))->level);
    }

    public function testItIsLimitedToThreePerHourPerAccountAndPerAddress(): void
    {
        $w = new GateWorld(checkbox: true);
        for ($i = 0; $i < 3; ++$i) {
            $this->oob($w, "203.0.113.{$i}");
        }
        try {
            $this->oob($w, '203.0.113.50', 'Alice ');
            self::fail('the fourth pass for one account must be refused');
        } catch (GateException $error) {
            self::assertSame(GateErrorCode::RateLimited, $error->errorCode);
            self::assertSame(429, $error->status);
            self::assertGreaterThan(0, $error->retryAfterSeconds);
        }
        // The address limit counts across accounts.
        for ($i = 0; $i < 3; ++$i) {
            $this->oob($w, '198.51.100.1', "user{$i}");
        }
        try {
            $this->oob($w, '198.51.100.1', 'user9');
            self::fail('the fourth pass for one address must be refused');
        } catch (GateException $error) {
            self::assertSame(GateErrorCode::RateLimited, $error->errorCode);
        }
        // An hour later both are free again.
        $w->advance(3_601_000);
        $this->oob($w);
        $this->oob($w, '198.51.100.1', 'user9');
    }

    public function testItRefusesACallWithoutAnActionAnAddressOrAnAccount(): void
    {
        $w = new GateWorld(checkbox: true);
        $bad = [
            ['', '1.1.1.1', 'a'], ['login', '', 'a'], ['login', '1.1.1.1', '  '], ['login', '1.1.1.1', ''],
            [str_repeat('x', 129), '1.1.1.1', 'a'], ['login', '1.1.1.1', str_repeat('a', 257)],
            [str_repeat("\u{1F600}", 65), '1.1.1.1', 'a'],
        ];
        foreach ($bad as $index => [$action, $ip, $account]) {
            try {
                $w->gate->passOutOfBand(new OutOfBandRequest($action, $ip, $account));
                self::fail("call {$index} must be refused");
            } catch (ConfigException) {
                self::assertTrue(true);
            }
        }
        // The documented limits themselves are fine.
        $w->gate->passOutOfBand(new OutOfBandRequest(str_repeat('x', 128), '1.1.1.1', str_repeat('a', 256)));
    }

    public function testItWorksWithoutTheCheckboxLevel(): void
    {
        $w = new GateWorld(checkbox: false);
        $this->oob($w);
        self::assertSame(RiskLevel::Pow, $w->gate->enforce(GateWorld::request(signals: new ClientSignals(deviceId: 'dev-alice', fillTimeMs: 4000)))->level);
    }

    public function testAStoreOutageWhileLeavingThePassAnswersUnavailableAndTheRateLimiterDenies(): void
    {
        $w = new GateWorld(checkbox: true);
        $w->store->down = true;
        try {
            $this->oob($w);
            self::fail('expected a refusal while the store is down');
        } catch (GateException $error) {
            // The limiter fails safe first (it denies), so the pass is never left.
            self::assertSame(GateErrorCode::RateLimited, $error->errorCode);
        }
        $w->store->down = false;
        self::assertSame(Level::Checkbox, $w->refusal(GateWorld::request(minLevel: Level::Checkbox))->level);
    }

    public function testAStoreOutageWhileConsumingThePassNeverLetsTheRequestThroughAndAsksAtLeastTheCheckbox(): void
    {
        $w = new GateWorld(checkbox: true);
        $this->oob($w);
        $w->store->down = true;
        $req = GateWorld::request(minLevel: Level::Checkbox);
        $error = $w->refusal($req);
        // Scoring degrades towards stricter, so the checkbox may even have become the puzzle.
        self::assertContains($error->level, [Level::Checkbox, Level::Captcha]);
        self::assertNotSame([], $w->errors);
        $w->store->down = false;
        // The pass was never consumed: it still works once the store is back.
        self::assertSame(RiskLevel::Checkbox, $w->gate->enforce($req)->level);
    }
}
