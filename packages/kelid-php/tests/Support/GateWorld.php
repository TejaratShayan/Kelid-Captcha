<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use Closure;
use TejaratShayan\Kelid\Challenge\IssuedChallenge;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Clearance\Clearance;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Gate\ChallengeLimits;
use TejaratShayan\Kelid\Gate\Gate;
use TejaratShayan\Kelid\Gate\GateChallengeRequest;
use TejaratShayan\Kelid\Gate\GateException;
use TejaratShayan\Kelid\Gate\GateRequest;
use TejaratShayan\Kelid\Gate\NoSolution;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\Risk;
use TejaratShayan\Kelid\Risk\RiskKeys;
use Throwable;

/**
 * A Gate on a controllable clock, a recording in-memory store that can be switched down, the
 * known-puzzle seam and a deterministic random source (the PHP twin of `world()` in the reference
 * test/gate.test.ts).
 */
final class GateWorld
{
    public const SECRET = 'test-secret-of-sufficient-length-000';
    public const START = 1_700_000_000_000;
    public const BROWSER = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
    public const OTHER_BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) Safari/605.1.15 Version/17.5';

    public int $now = self::START;

    public readonly RecordingStore $store;
    public readonly Kelid $kelid;
    public readonly Risk $risk;
    public readonly ?Clearance $clearance;
    public readonly Gate $gate;
    public readonly KnownPuzzles $solver;

    /** @var list<Throwable> errors the store layers reported */
    public array $errors = [];

    /**
     * @param int|false $pow proof of work difficulty, or false for none
     * @param array<string, mixed> $risk deep-partial risk config overrides
     * @param ChallengeLimits|false|null $limits
     */
    public function __construct(
        int|false $pow = 300,
        bool $checkbox = false,
        bool $accessible = false,
        bool $clearance = true,
        int $budget = 3,
        array $risk = [],
        ChallengeLimits|false|null $limits = null,
        int $ttlSeconds = 120,
        int $seed = 7,
    ) {
        $this->store = new RecordingStore($this->clock());
        $this->solver = new KnownPuzzles();
        $this->kelid = new Kelid(new KelidOptions(
            secret: self::SECRET,
            store: $this->store,
            ttlSeconds: $ttlSeconds,
            accessible: $accessible,
            powDifficulty: $pow,
            checkbox: $checkbox,
            clock: $this->clock(),
            random: new MulberryRandom($seed),
            puzzleSource: static fn(PuzzleType $type): GeneratedPuzzle => KnownPuzzles::source($type),
        ));
        $onError = function (Throwable $error): void {
            $this->errors[] = $error;
        };
        $this->risk = new Risk($this->store, $risk, $this->clock(), $onError);
        $this->clearance = $clearance ? new Clearance($this->store, $this->risk, costlyBudget: $budget, clock: $this->clock()) : null;
        $this->gate = new Gate($this->kelid, $this->risk, $this->store, $this->clearance, $limits, $this->clock(), $onError);
    }

    /** @return Closure(): int */
    public function clock(): Closure
    {
        return fn(): int => $this->now;
    }

    public function advance(int $ms): void
    {
        $this->now += $ms;
    }

    public static function request(
        string $action = 'login',
        ?RiskKeys $keys = null,
        ?ClientSignals $signals = null,
        ?string $userAgent = self::BROWSER,
        mixed $solution = null,
        int|float $cost = 0,
        ?Level $minLevel = null,
        bool $withoutSignals = false,
    ): GateRequest {
        return new GateRequest(
            action: $action,
            keys: $keys ?? new RiskKeys('203.0.113.7', 'alice', 'alice'),
            signals: $withoutSignals ? null : ($signals ?? new ClientSignals(deviceId: 'dev-alice', fillTimeMs: 4000, jsOk: true)),
            userAgent: $userAgent,
            solution: $solution ?? NoSolution::Absent,
            cost: $cost,
            minLevel: $minLevel,
        );
    }

    /** A copy of the request carrying `$solution` (which may be `null`). */
    public static function withSolution(GateRequest $request, mixed $solution): GateRequest
    {
        return new GateRequest($request->action, $request->keys, $request->signals, $request->userAgent, $solution, $request->cost, $request->minLevel);
    }

    /** Requests a challenge like the browser would. */
    public function challengeFor(GateRequest $request, Level $level = Level::Captcha): IssuedChallenge
    {
        return $this->gate->challenge(new GateChallengeRequest(
            action: $request->action,
            ip: $request->keys->ip,
            deviceId: $request->signals?->deviceId,
            level: $level,
            userAgent: $request->userAgent,
        ));
    }

    /**
     * Requests a challenge, waits like a person and solves it.
     *
     * @return array<string, mixed>
     */
    public function solved(GateRequest $request, Level $level = Level::Captcha): array
    {
        $challenge = $this->challengeFor($request, $level);
        $this->advance(5000);

        return $this->solver->solve($challenge);
    }

    /** What the gate refused with, or a test failure when it let the request through. */
    public function refusal(GateRequest $request): GateException
    {
        try {
            $this->gate->enforce($request);
        } catch (GateException $error) {
            return $error;
        }

        throw new \PHPUnit\Framework\AssertionFailedError('expected the gate to refuse');
    }
}
