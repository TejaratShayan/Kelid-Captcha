<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Gate;

use Closure;
use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\FailureReason;
use TejaratShayan\Kelid\Challenge\IssuedChallenge;
use TejaratShayan\Kelid\Challenge\KelidProof;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Clearance\Clearance;
use TejaratShayan\Kelid\Clearance\ClearanceEndReason;
use TejaratShayan\Kelid\Clearance\ClearanceScope;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Exception\KelidException;
use TejaratShayan\Kelid\Http\IpPrefix;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Pow\ProofOfWork;
use TejaratShayan\Kelid\RateLimit\RateLimiter;
use TejaratShayan\Kelid\RateLimit\RateLimitRule;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\Risk;
use TejaratShayan\Kelid\Risk\RiskContext;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Risk\RiskOutcome;
use TejaratShayan\Kelid\Store\KeyHash;
use TejaratShayan\Kelid\Store\StoreInterface;
use TejaratShayan\Kelid\Support\Utf16;
use Throwable;

/**
 * Ties the layers together: rate limit, risk score, challenge, verification and clearance.
 *
 * Call {@see self::enforce()} first in a protected endpoint, then report how it ended with
 * {@see self::recordOutcome()}. Issue challenges with {@see self::challenge()}, which is rate
 * limited per address, network prefix and device.
 *
 * Races and failures (all state lives in the shared store, so any number of PHP workers and Node
 * instances may serve one deployment):
 *  - a solution is consumed with the store's atomic `getDel`, so of N parallel submissions of it
 *    exactly one passes and the others see `expired`;
 *  - an out-of-band pass is a single `getDel` as well: exactly one request uses it;
 *  - counters are commutative adds (no lost updates); the clearance budget is an atomic `incr`;
 *  - a store outage while a solution has to be checked fails closed (`unavailable`, 503); scoring
 *    degrades towards stricter, never looser; the checkbox escalation counter errs to "too many".
 *
 * Store keys, windows and TTLs equal the Node server's.
 */
final class Gate
{
    /** The work of the accessible challenge is multiplied by this: the client chooses it, so it must not be the easy way. */
    private const ACCESSIBLE_POW_FACTOR = 4;
    private const POW_SCALE_WINDOW_MS = 15 * 60_000;
    /** Doubtful checkboxes tolerated per device and per address in the window; beyond them a checkbox challenge is a puzzle. */
    private const ESCALATION_LIMIT = 3;
    private const ESCALATION_WINDOW_MS = 15 * 60_000;
    private const OOB_PASS_TTL_SECONDS = 300;
    private const FAILURE_RETRY_SECONDS = 5;
    private const USER_AGENT_UNITS = 512;

    public readonly RateLimiter $limiter;

    private readonly bool $limited;

    /** @var Closure(): int */
    private readonly Closure $clock;

    /** @var (Closure(Throwable): void)|null */
    private readonly ?Closure $onError;

    /**
     * @param ChallengeLimits|false|null $challengeLimits limits on issuing challenges (`null`: the defaults,
     *                                                    `false`: none; the accessible challenge is always limited)
     * @param (Closure(): int)|null $clock current time in milliseconds
     * @param (Closure(Throwable): void)|null $onError receives store errors (logging)
     *
     * @throws ConfigException when the checkbox threshold does not lie between the pow and captcha thresholds
     */
    public function __construct(
        public readonly Kelid $kelid,
        public readonly Risk $risk,
        private readonly StoreInterface $store,
        private readonly ?Clearance $clearance = null,
        ChallengeLimits|false|null $challengeLimits = null,
        ?Closure $clock = null,
        ?Closure $onError = null,
    ) {
        if ($kelid->checkboxEnabled) {
            $pow = $risk->config->thresholds->pow;
            $captcha = $risk->config->thresholds->captcha;
            $threshold = $risk->config->checkbox->threshold;
            if (!($pow < $threshold && $threshold < $captcha)) {
                throw new ConfigException('risk checkbox.threshold must lie between thresholds.pow and thresholds.captcha');
            }
        }
        $this->clock = $clock ?? static fn(): int => (int) (microtime(true) * 1000);
        $this->onError = $onError;
        $limits = $challengeLimits instanceof ChallengeLimits ? $challengeLimits : new ChallengeLimits();
        $accessible = new RateLimitRule(5, 15 * 60);
        $oob = new RateLimitRule(3, 3600);
        $this->limiter = new RateLimiter(
            $store,
            [
                'challenge:ip' => $limits->perIp,
                'challenge:prefix' => $limits->perIpPrefix,
                'challenge:device' => $limits->perDevice,
                'challenge:accessible-ip' => $accessible,
                'challenge:accessible-device' => $accessible,
                'oob:account' => $oob,
                'oob:ip' => $oob,
            ],
            'deny',
            $this->clock,
            $onError,
        );
        $this->limited = $challengeLimits !== false;
    }

    /**
     * The call an endpoint makes first: assesses the attempt; when the score demands a challenge,
     * accepts the request only with a valid solution (otherwise throws `challenge_required`); when
     * it demands a block, throws `blocked` (429 + Retry-After). Store outages fail closed
     * (`unavailable`, 503) when a solution has to be checked.
     *
     * @throws GateException when the request must not proceed
     */
    public function enforce(GateRequest $request): GateResult
    {
        $assessment = $this->risk->assess($request->action, $request->keys, new RiskContext($request->signals, $request->userAgent));
        $level = $assessment->level;
        // The checkbox band sits inside the pow band (and only exists when it is enabled).
        if ($this->kelid->checkboxEnabled && $level === RiskLevel::Pow && $assessment->score >= $this->risk->config->checkbox->threshold) {
            $level = RiskLevel::Checkbox;
        }
        // Without the checkbox level the closest stricter one is the puzzle.
        $minLevel = $request->minLevel === Level::Checkbox && !$this->kelid->checkboxEnabled ? Level::Captcha : $request->minLevel;
        if ($minLevel !== null && $level !== RiskLevel::Block && self::order($minLevel->value) > self::order($level->value)) {
            $level = RiskLevel::from($minLevel->value);
        }
        // Without proof of work there is no invisible level.
        if ($level === RiskLevel::Pow && !$this->kelid->powEnabled()) {
            $level = RiskLevel::Allow;
        }
        $scope = new ClearanceScope($request->action, $request->keys->ip, $request->signals?->deviceId, $request->keys->subject, $request->keys->account);

        if ($level === RiskLevel::Allow) {
            return new GateResult($level, $assessment, false);
        }
        if ($level === RiskLevel::Block) {
            // Block always wins, and a clearance does not outlive it.
            $this->clearance?->revoke($scope, ClearanceEndReason::Block);
            throw new GateException(GateErrorCode::Blocked, retryAfterSeconds: $this->risk->config->blockRetryAfterSeconds);
        }
        $required = Level::from($level->value);

        // A puzzle solved recently, with nothing suspicious since, waives the next one (not the pow).
        // It waives the checkbox too: a puzzle is the stronger proof.
        if (
            ($level === RiskLevel::Captcha || $level === RiskLevel::Checkbox)
            && !$request->hasSolution()
            && $this->clearance !== null
            && $this->clearance->check($scope, $assessment, $request->cost)
        ) {
            return new GateResult($level, $assessment, true);
        }

        $deviceId = $request->signals?->deviceId;

        if (!$request->hasSolution()) {
            if (($level === RiskLevel::Pow || $level === RiskLevel::Checkbox) && $request->keys->account !== null) {
                // The out-of-band pass of this exact action, device and account (single use).
                $used = null;
                try {
                    $used = $this->store->getDel(self::oobKey($request->action, self::bindOf($request->keys->ip, $deviceId), $request->keys->account));
                } catch (Throwable $error) {
                    $this->report($error);
                }
                if ($used !== null) {
                    return new GateResult($level, $assessment, false);
                }
            }
            // Too many doubtful checkboxes recently: do not offer another one.
            $askFor = $required === Level::Checkbox && $this->escalationsReached($request->keys->ip, $deviceId)
                ? Level::Captcha
                : $required;

            throw new GateException(GateErrorCode::ChallengeRequired, $askFor, $request->action);
        }

        try {
            $verdict = $this->kelid->verify($request->solution, new VerifyContext(
                action: $request->action,
                bindTo: self::bindOf($request->keys->ip, $deviceId),
                required: $required,
                softContext: self::softContextOf($request->keys->ip, $request->userAgent),
            ));
        } catch (Throwable $error) {
            $this->report($error);

            throw new GateException(GateErrorCode::Unavailable, retryAfterSeconds: self::FAILURE_RETRY_SECONDS);
        }
        if (!$verdict->ok || $verdict->proof === null) {
            if ($verdict->reason === FailureReason::Escalate) {
                $this->escalate($request, $deviceId);
            }
            // A judged failure (wrong answer, bad PoW or trace) feeds the risk engine to bound guessers;
            // `expired` was never judged so it does not penalise the caller.
            if ($verdict->reason === FailureReason::Invalid) {
                $this->risk->recordOutcome($request->action, $request->keys, RiskOutcome::Failure, new RiskContext($request->signals));
            }

            throw new GateException(GateErrorCode::ChallengeRequired, $required, $request->action, $verdict->reason);
        }
        $proof = $verdict->proof;
        if ($proof->level === Level::Checkbox) {
            // A valid checkbox that is still doubtful becomes a puzzle: an untrusted-event or
            // degraded-store or attack-time pass is not enough, and neither is an unobserved
            // (keyboard, touch) activation while the score is already high. Nothing says which.
            $threshold = $this->risk->config->checkbox->threshold;
            $margin = $this->risk->config->checkbox->assistedMargin;
            $signals = $request->signals;
            if (
                $signals?->untrusted === true
                || $signals?->webdriver === true
                || $signals?->tampered === true
                || $signals?->hidden === true
                || $assessment->degraded
                || $assessment->underAttack
                || ($proof->input !== 'pointer' && $assessment->score >= $threshold + $margin)
            ) {
                $this->escalate($request, $deviceId);
            }
        }
        // Only a solved puzzle earns a clearance; a checkbox pass never does.
        if ($required === Level::Captcha || ($required === Level::Checkbox && $proof->level === Level::Captcha)) {
            $this->clearance?->grant($proof, $scope, $assessment, $request->cost);
        }

        return new GateResult($level, $assessment, false);
    }

    /** Reports how the attempt ended (feeds the risk counters). Never throws. */
    public function recordOutcome(GateRequest $request, RiskOutcome $outcome): void
    {
        $this->risk->recordOutcome($request->action, $request->keys, $outcome, new RiskContext($request->signals));
    }

    /**
     * Accessibility alternative to the puzzle and the checkbox (WCAG 2.2 SC 3.3.8): for a person
     * who cannot solve them and has just proven control of a channel you own (an SMS or e-mail code
     * YOU sent and checked). Kelid cannot send or check a code itself: call this ONLY after your
     * own out-of-band verification succeeded, never on a client's say-so.
     *
     * It leaves a single-use pass (5 minutes) for this action, this device (or address when there
     * is no device id) and this account: the next `enforce` of exactly that, asking for the `pow`
     * or `checkbox` level and carrying no solution, is let through. It never covers a `captcha`
     * level and is not a clearance. Rate limited to 3 per hour per account and per address
     * (`rate_limited` otherwise). Returns a proof equivalent to a checkbox pass.
     *
     * @throws ConfigException when the action, address or account is missing or too long
     * @throws GateException `rate_limited`, or `unavailable` when the store fails
     */
    public function passOutOfBand(OutOfBandRequest $request): KelidProof
    {
        if ($request->action === '' || Utf16::length($request->action) > 128) {
            throw new ConfigException('action must be a non-empty string of at most 128 characters');
        }
        if ($request->ip === '' || RiskKeys::trim($request->account) === '' || Utf16::length($request->account) > 256) {
            throw new ConfigException('passOutOfBand needs the client address and the account');
        }
        $result = $this->limiter->consumeAll([
            ['oob:account', self::canonical($request->account)],
            ['oob:ip', $request->ip],
        ]);
        if (!$result->allowed) {
            throw new GateException(GateErrorCode::RateLimited, retryAfterSeconds: $result->retryAfterSeconds);
        }
        $bind = self::bindOf($request->ip, $request->signals?->deviceId);
        try {
            $this->store->set(self::oobKey($request->action, $bind, $request->account), '1', self::OOB_PASS_TTL_SECONDS);
        } catch (Throwable $error) {
            $this->report($error);

            throw new GateException(GateErrorCode::Unavailable, retryAfterSeconds: self::FAILURE_RETRY_SECONDS);
        }

        return new KelidProof($request->action, Level::Checkbox, null, $bind, ($this->clock)(), false);
    }

    /**
     * Issues a challenge, rate limited per IP, network prefix and device.
     *
     * @throws GateException `rate_limited` or `unavailable`
     * @throws ConfigException when the request asks for something the configuration does not allow
     */
    public function challenge(GateChallengeRequest $request): IssuedChallenge
    {
        if ($this->limited) {
            $result = $this->limiter->consumeAll([
                ['challenge:ip', $request->ip],
                ['challenge:prefix', IpPrefix::of($request->ip)],
                ['challenge:device', $request->deviceId],
            ]);
            if (!$result->allowed) {
                throw new GateException(GateErrorCode::RateLimited, retryAfterSeconds: $result->retryAfterSeconds);
            }
        }
        if ($request->accessible) {
            $result = $this->limiter->consumeAll([
                ['challenge:accessible-ip', $request->ip],
                ['challenge:accessible-device', $request->deviceId],
            ]);
            if (!$result->allowed) {
                throw new GateException(GateErrorCode::RateLimited, retryAfterSeconds: $result->retryAfterSeconds);
            }
        }
        $level = $request->level;
        if ($level === Level::Checkbox && $this->kelid->checkboxEnabled && $this->escalationsReached($request->ip, $request->deviceId)) {
            $level = Level::Captcha;
        }
        try {
            $scaledPow = $this->scalePow($request);

            return $this->kelid->challenge(new ChallengeRequest(
                action: $request->action,
                bindTo: self::bindOf($request->ip, $request->deviceId),
                avoid: $request->avoid,
                level: $level,
                softContext: $level === Level::Checkbox ? self::softContextOf($request->ip, $request->userAgent) : null,
                accessible: $request->accessible,
                powDifficulty: $scaledPow,
            ));
        } catch (Throwable $error) {
            if ($error instanceof KelidException && $error->reason === 'config') {
                throw $error;
            }
            $this->report($error);
            $busy = $error instanceof KelidException && $error->reason === 'busy';

            throw new GateException(
                $busy ? GateErrorCode::RateLimited : GateErrorCode::Unavailable,
                retryAfterSeconds: ($error instanceof KelidException ? $error->retryAfterSeconds : null) ?? self::FAILURE_RETRY_SECONDS,
            );
        }
    }

    /** An escalation is not a failure: nothing is counted against the caller, a puzzle follows. */
    private function escalate(GateRequest $request, ?string $deviceId): never
    {
        $this->recordEscalation($request->keys->ip, $deviceId);

        throw new GateException(GateErrorCode::ChallengeRequired, Level::Captcha, $request->action);
    }

    private static function order(string $level): int
    {
        return match ($level) {
            'allow' => 0,
            'pow' => 1,
            'checkbox' => 2,
            'captcha' => 3,
            default => 4,
        };
    }

    /** A challenge is bound to the device, or to the address when there is none. */
    private static function bindOf(string $ip, ?string $deviceId): string
    {
        return $deviceId !== null ? 'dev:' . $deviceId : 'ip:' . $ip;
    }

    /**
     * The parts of a request a checkbox answer must still match when it arrives: the network prefix
     * and the first 512 UTF-16 units of the user agent.
     *
     * @return list<string>
     */
    private static function softContextOf(string $ip, ?string $userAgent): array
    {
        return [IpPrefix::of($ip), Utf16::truncate($userAgent ?? '', self::USER_AGENT_UNITS)];
    }

    /**
     * `normalize('NFKC').trim().toLowerCase()`, the same canonical form the risk counters use.
     */
    private static function canonical(string $value): string
    {
        return (new RiskKeys('-', $value))->canonical()->account ?? '';
    }

    private static function oobKey(string $action, string $bind, string $account): string
    {
        return 'oob:pass:' . KeyHash::of(implode("\0", [$action, $bind, self::canonical($account)]));
    }

    /** @return list<string> */
    private static function escalationKeys(string $ip, ?string $deviceId): array
    {
        $keys = ['esc:ip:' . KeyHash::of($ip)];
        if ($deviceId !== null) {
            $keys[] = 'esc:dev:' . KeyHash::of($deviceId);
        }

        return $keys;
    }

    /** Escalations of this address or device in the window; a store error counts as "too many" (stricter). */
    private function escalationsReached(string $ip, ?string $deviceId): bool
    {
        try {
            $since = ($this->clock)() - self::ESCALATION_WINDOW_MS;
            $max = 0;
            foreach (self::escalationKeys($ip, $deviceId) as $key) {
                $max = max($max, $this->store->windowCount($key, $since));
            }

            return $max >= self::ESCALATION_LIMIT;
        } catch (Throwable $error) {
            $this->report($error);

            return true;
        }
    }

    private function recordEscalation(string $ip, ?string $deviceId): void
    {
        try {
            $now = ($this->clock)();
            foreach (self::escalationKeys($ip, $deviceId) as $key) {
                $this->store->windowAdd($key, $now, self::ESCALATION_WINDOW_MS + 60_000, 20);
            }
        } catch (Throwable $error) {
            $this->report($error);
        }
    }

    /**
     * Adaptive proof of work: the work grows with the failures of this address and device in the
     * last 15 minutes (x2 per 2 failures, at most x8) and triples while the deployment is under
     * attack. Best effort: a store error leaves the base difficulty (never blocks issuing).
     */
    private function scalePow(GateChallengeRequest $request): ?int
    {
        $base = $this->kelid->powDifficulty;
        if ($base === null) {
            return null;
        }
        $factor = $request->accessible ? self::ACCESSIBLE_POW_FACTOR : 1;
        try {
            if ($this->risk->isUnderAttack()) {
                $factor *= 3;
            }
            $failures = $this->risk->failuresSince(
                new RiskKeys($request->ip),
                $request->deviceId === null ? null : new RiskContext(new ClientSignals(deviceId: $request->deviceId)),
                ($this->clock)() - self::POW_SCALE_WINDOW_MS,
            );
            $factor *= min(8, 2 ** intdiv($failures, 2));
        } catch (Throwable $error) {
            $this->report($error);
        }

        // The scaled work is capped at ADAPTIVE_MAX so a slow phone still finishes within the
        // client's time budget; a higher configured base is never lowered.
        return $factor === 1 ? null : (int) max($base, min(ProofOfWork::ADAPTIVE_MAX, $base * $factor));
    }

    private function report(Throwable $error): void
    {
        if ($this->onError !== null) {
            ($this->onError)($error);
        }
    }
}
