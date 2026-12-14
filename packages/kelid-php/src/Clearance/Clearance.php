<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Clearance;

use Closure;
use JsonException;
use TejaratShayan\Kelid\Challenge\KelidProof;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Http\IpPrefix;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\Risk;
use TejaratShayan\Kelid\Risk\RiskAssessment;
use TejaratShayan\Kelid\Risk\RiskContext;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Store\KeyHash;
use TejaratShayan\Kelid\Store\StoreInterface;
use TejaratShayan\Kelid\Support\JsLowerCase;
use Throwable;

/**
 * Solve clearance: after a correct puzzle the device may skip the puzzle of the same action
 * family for `$ttlSeconds`, instead of seeing one on every attempt. The invisible proof of work is
 * not waived.
 *
 * The record is keyed by action family + device + network prefix (/24, /48) + subject; it stores
 * the grant time and the risk score at that time and is not consumed by use. Every check ends it
 * (deletes it, so the next attempt needs a new puzzle) when something suspicious happened since:
 * new failures, a score rise, attack mode, automation signals, or the costly-action budget being
 * used up. With the store degraded a clearance is not honoured (fail safe, nothing is deleted).
 *
 * Races: a grant is one `incr` (its generation) and one `set` (concurrent grants: last wins, both valid, each with its own budget); the budget is an atomic
 * `incr`, so of N concurrent costly actions exactly `$costlyBudget` pass; a revoke is one `del`.
 * Store keys and the stored JSON match the Node server.
 */
final class Clearance
{
    /** Signals that name a script rather than a person; a clearance never survives them. */
    private const AUTOMATION_REASONS = ['webdriver', 'untrusted', 'tampered', 'automationUserAgent', 'missingJs', 'fastFill'];

    /** Whether clearances are switched on (`$ttlSeconds > 0`). */
    public readonly bool $enabled;

    /** @var Closure(): int */
    private readonly Closure $clock;

    /** @var Closure(string): string */
    private readonly Closure $family;

    /**
     * @param Risk|null $risk the risk engine, used to see whether anything suspicious happened since the grant
     * @param int $ttlSeconds how long a solved puzzle stays valid (default 30 minutes); 0 switches clearances off
     * @param int $costlyBudget costly actions (an SMS, an email, a payment) a clearance may cover; the puzzle
     *                          that earned it counts as the first one, cheap actions (cost 0) are not limited
     * @param (Closure(string): string)|null $family maps an action to its family; a puzzle solved for one action clears the whole family (default: the action itself)
     * @param int $maxNewFailures new failures (account/device/address) since the grant that end the clearance
     * @param int|float $scoreMargin a score this many points above the score at grant time ends the clearance
     * @param (Closure(): int)|null $clock current time in milliseconds
     * @param (Closure(Throwable): void)|null $onError
     */
    public function __construct(
        private readonly StoreInterface $store,
        private readonly ?Risk $risk = null,
        private readonly int $ttlSeconds = 1800,
        private readonly int $costlyBudget = 3,
        ?Closure $family = null,
        private readonly int $maxNewFailures = 2,
        private readonly int|float $scoreMargin = 25,
        ?Closure $clock = null,
        private readonly ?Closure $onError = null,
    ) {
        $this->enabled = $ttlSeconds > 0;
        $this->clock = $clock ?? static fn(): int => (int) (microtime(true) * 1000);
        $this->family = $family ?? static fn(string $action): string => $action;
    }

    /**
     * Remembers that this device solved a puzzle. Needs a {@see KelidProof} (only a verified answer
     * yields one) and never throws. Returns false when no clearance was granted (disabled, no
     * device, automation signals, store error, a proof that is not a visual puzzle). The proof's own
     * use counts `$cost` costly actions.
     */
    public function grant(KelidProof $proof, ClearanceScope $scope, RiskAssessment $assessment, int|float $cost = 0): bool
    {
        if ($proof->level !== Level::Captcha || $proof->accessible) {
            return false;
        }
        $key = $this->keyOf($scope);
        if ($this->ttlSeconds <= 0 || $key === null || $assessment->degraded) {
            return false;
        }
        // A script that solves puzzles gains nothing from a clearance.
        if (self::isAutomated($assessment->reasons)) {
            return false;
        }
        try {
            // One atomic counter per scope: the grant's unique generation, so two grants in the
            // same millisecond never share a budget.
            $gen = $this->store->incr($key . ':gen', $this->ttlSeconds + 60);
            $grantedAtMs = ($this->clock)();
            $this->store->set(
                $key,
                json_encode(
                    ['grantedAtMs' => $grantedAtMs, 'gen' => $gen, 'score' => $assessment->score, 'underAttack' => $assessment->underAttack],
                    JSON_THROW_ON_ERROR,
                ),
                $this->ttlSeconds,
            );
            // The puzzle just solved covers the action it was solved for.
            if ($cost > 0) {
                $this->spend($key, $grantedAtMs, $gen, $cost);
            }
        } catch (Throwable $error) {
            $this->report($error);

            return false;
        }

        return true;
    }

    /**
     * Is there a valid clearance for this attempt? `$cost` is the number of costly actions the
     * attempt represents (0 for an ordinary one). Ends the clearance (and answers false) when
     * something suspicious happened since the grant or the budget is used up.
     */
    public function check(ClearanceScope $scope, RiskAssessment $assessment, int|float $cost = 0): bool
    {
        $key = $this->keyOf($scope);
        if ($this->ttlSeconds <= 0 || $key === null || $assessment->degraded) {
            return false;
        }
        try {
            $raw = $this->store->get($key);
            if ($raw === null) {
                return false;
            }
            $stored = $this->parse($raw);
        } catch (Throwable $error) {
            $this->report($error);

            return false;
        }

        $ended = null;
        if (self::isAutomated($assessment->reasons)) {
            $ended = ClearanceEndReason::Automation;
        } elseif ($assessment->underAttack && !$stored['underAttack']) {
            $ended = ClearanceEndReason::AttackMode;
        } elseif ($assessment->score - $stored['score'] > $this->scoreMargin) {
            $ended = ClearanceEndReason::ScoreRise;
        } elseif ($this->risk !== null) {
            try {
                $failures = $this->risk->failuresSince(
                    new RiskKeys($scope->ip, $scope->account, $scope->subject),
                    $scope->deviceId === null ? null : new RiskContext(new ClientSignals(deviceId: $scope->deviceId)),
                    $stored['grantedAtMs'],
                );
                if ($failures > $this->maxNewFailures) {
                    $ended = ClearanceEndReason::NewFailures;
                }
            } catch (Throwable $error) {
                // Cannot tell whether new failures happened: do not honour the clearance this time.
                $this->report($error);

                return false;
            }
        }
        if ($ended === null) {
            try {
                if (!$this->spend($key, $stored['grantedAtMs'], $stored['gen'], $cost)) {
                    $ended = ClearanceEndReason::Budget;
                }
            } catch (Throwable $error) {
                $this->report($error);

                return false;
            }
        }
        if ($ended !== null) {
            $this->revokeKey($key);

            return false;
        }

        return true;
    }

    /** Ends the clearance of this scope (a block, a password change, a logout). Never throws. */
    public function revoke(ClearanceScope $scope, ClearanceEndReason $reason = ClearanceEndReason::Manual): void
    {
        $key = $this->keyOf($scope);
        if ($key !== null) {
            $this->revokeKey($key);
        }
    }

    private function keyOf(ClearanceScope $scope): ?string
    {
        if ($scope->deviceId === null) {
            return null;
        }

        return 'clear:' . KeyHash::of(implode("\0", [
            ($this->family)($scope->action),
            $scope->deviceId,
            IpPrefix::of($scope->ip),
            $scope->subject === null ? '-' : JsLowerCase::of(RiskKeys::trim($scope->subject)),
        ]));
    }

    /**
     * @param list<string> $reasons
     */
    private static function isAutomated(array $reasons): bool
    {
        return array_intersect($reasons, self::AUTOMATION_REASONS) !== [];
    }

    /**
     * @return array{grantedAtMs: int, gen: int|null, score: int|float, underAttack: bool}
     *
     * @throws JsonException when the stored record is not the expected JSON
     */
    private function parse(string $raw): array
    {
        $data = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
        if (!\is_array($data)
            || !isset($data['grantedAtMs'])
            || !\is_int($data['grantedAtMs'])
            || !(\is_int($data['score'] ?? null) || \is_float($data['score'] ?? null))
            || !\is_bool($data['underAttack'] ?? null)) {
            throw new JsonException('malformed clearance record');
        }

        $gen = $data['gen'] ?? null;
        if ($gen !== null && !\is_int($gen)) {
            throw new JsonException('malformed clearance record');
        }

        return ['grantedAtMs' => $data['grantedAtMs'], 'gen' => $gen, 'score' => $data['score'], 'underAttack' => $data['underAttack']];
    }

    /** Consumes `$cost` from the budget of this grant; false when it would exceed it. */
    private function spend(string $key, int $grantedAtMs, ?int $gen, int|float $cost): bool
    {
        if ($cost <= 0) {
            return true;
        }
        // `$cost` may come from request data: a non-finite or huge value must neither pass for free
        // (NaN) nor spin the loop; anything beyond the budget is refused after `budget + 1` units.
        $units = is_finite($cost) ? (int) min(ceil($cost), $this->costlyBudget + 1) : $this->costlyBudget + 1;
        // Records written before the generation existed keep their budget keyed by the grant time alone.
        $budgetKey = $gen === null ? $key . ':budget:' . $grantedAtMs : $key . ':budget:' . $grantedAtMs . ':' . $gen;
        $used = 0;
        for ($unit = 0; $unit < $units; ++$unit) {
            $used = $this->store->incr($budgetKey, $this->ttlSeconds + 60);
        }

        return $used <= $this->costlyBudget;
    }

    private function revokeKey(string $key): void
    {
        try {
            $this->store->del($key);
        } catch (Throwable $error) {
            $this->report($error);
        }
    }

    private function report(Throwable $error): void
    {
        if ($this->onError !== null) {
            ($this->onError)($error);
        }
    }
}
