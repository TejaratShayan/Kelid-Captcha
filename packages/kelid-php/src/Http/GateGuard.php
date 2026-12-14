<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

use Closure;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Gate\Gate;
use TejaratShayan\Kelid\Gate\GateRequest;
use TejaratShayan\Kelid\Gate\NoSolution;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\RiskKeys;
use Throwable;

/**
 * Runs {@see Gate::enforce()} for one protected route from plain arrays, and answers a refusal
 * with the response to send (403 `challenge_required`, 429 `blocked` with `Retry-After`, 503).
 *
 * ```php
 * $guard = new GateGuard($gate, 'send-sms', minLevel: Level::Captcha, cost: 1,
 *     keys: fn (array $body) => ['account' => (string) ($body['phone'] ?? '')]);
 * $outcome = $guard->check($body, new RequestInfo($ip, $userAgent));
 * if (!$outcome->isAllowed()) { send($outcome->response); return; }
 * ```
 *
 * By default the solution is `$body['kelid']` and the signals are `$body['kelidSignals']`.
 */
final class GateGuard
{
    /**
     * @param int|float|(Closure(array<array-key, mixed>): (int|float)) $cost costly actions an attempt represents (an SMS = 1), or a function of the body
     * @param (Closure(array<array-key, mixed>): array{account?: string|null, subject?: string|null})|null $keys account and subject of the request, from the body
     * @param (Closure(array<array-key, mixed>): mixed)|null $solution where the solution lives in the body; return {@see NoSolution::Absent} for none
     * @param (Closure(array<array-key, mixed>): (ClientSignals|null))|null $signals where the client signals live in the body
     */
    public function __construct(
        public readonly Gate $gate,
        private readonly string $action,
        private readonly ?Level $minLevel = null,
        private readonly int|float|Closure $cost = 0,
        private readonly ?Closure $keys = null,
        private readonly ?Closure $solution = null,
        private readonly ?Closure $signals = null,
    ) {}

    /**
     * Enforces the gate for a decoded body. Errors that are not a refusal (a bug, an exception of
     * your own `keys` function) are not swallowed: they propagate.
     *
     * @param array<array-key, mixed> $body the decoded JSON body (or the form fields)
     */
    public function check(array $body, RequestInfo $request): GuardOutcome
    {
        $extra = $this->keys === null ? [] : ($this->keys)($body);
        $gateRequest = new GateRequest(
            action: $this->action,
            keys: new RiskKeys($request->ip, $extra['account'] ?? null, $extra['subject'] ?? null),
            signals: ($this->signals === null ? null : ($this->signals)($body)) ?? SignalsParser::parse($body['kelidSignals'] ?? null),
            userAgent: $request->userAgent,
            solution: $this->solution === null
                ? (array_key_exists('kelid', $body) ? $body['kelid'] : NoSolution::Absent)
                : ($this->solution)($body),
            cost: $this->cost instanceof Closure ? ($this->cost)($body) : $this->cost,
            minLevel: $this->minLevel,
        );
        try {
            return GuardOutcome::allowed($this->gate->enforce($gateRequest), $gateRequest);
        } catch (Throwable $error) {
            $response = ErrorMapper::toResult($error);
            if ($response->status === 500) {
                throw $error;
            }

            return GuardOutcome::refused($response, $gateRequest);
        }
    }

    /**
     * The same for a whole request: reads the client address (honouring `$options->trustProxy`)
     * and the user agent, and decodes the JSON body within `$options->maxBodyBytes`. A body that is
     * too large or not JSON is answered with 413 or 400 without reaching the gate.
     *
     * @param array<array-key, mixed>|null $parsedBody a body your framework already parsed (form fields); used instead of the raw body
     */
    public function checkRequest(PlainRequest $request, ?HttpOptions $options = null, ?array $parsedBody = null): GuardOutcome
    {
        $options ??= new HttpOptions();
        if ($parsedBody !== null) {
            $body = $parsedBody;
        } else {
            $max = $options->maxBodyBytes;
            try {
                if ($request->declaredLength !== null && $request->declaredLength > $max) {
                    throw BodyException::tooLarge();
                }
                $decoded = $request->isJson() || $request->header('content-type') === null
                    ? BodyDecoder::decode($request->body, $max)
                    : [];
            } catch (BodyException $error) {
                return GuardOutcome::refused($error->toResult());
            }
            $body = is_array($decoded) && ($decoded === [] || !array_is_list($decoded)) ? $decoded : [];
        }

        return $this->check($body, new RequestInfo(
            ClientIp::resolve($request->header('x-forwarded-for'), $request->remoteAddr, $options->trustProxy),
            $request->header('user-agent'),
        ));
    }
}
