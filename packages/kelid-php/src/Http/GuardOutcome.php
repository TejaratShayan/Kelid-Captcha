<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

use TejaratShayan\Kelid\Gate\GateRequest;
use TejaratShayan\Kelid\Gate\GateResult;

/**
 * The verdict of {@see GateGuard}: either the request may proceed ({@see self::$result}) or
 * {@see self::$response} is what to send instead. {@see self::$request} is what was enforced; hand
 * it to `Gate::recordOutcome()` when the protected work is done.
 */
final readonly class GuardOutcome
{
    private function __construct(
        public ?GateResult $result,
        public ?HttpResult $response,
        public ?GateRequest $request,
    ) {}

    public static function allowed(GateResult $result, GateRequest $request): self
    {
        return new self($result, null, $request);
    }

    public static function refused(HttpResult $response, ?GateRequest $request = null): self
    {
        return new self(null, $response, $request);
    }

    /** True when the request may proceed. */
    public function isAllowed(): bool
    {
        return $this->result !== null;
    }
}
