<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

use TejaratShayan\Kelid\Exception\KelidException;
use TejaratShayan\Kelid\Gate\GateException;
use Throwable;

/** Maps a gate or generator error to a response; anything else is a plain 500 without details. */
final class ErrorMapper
{
    private function __construct() {}

    public static function toResult(Throwable $error): HttpResult
    {
        if ($error instanceof GateException) {
            return new HttpResult($error->status, HttpResult::NO_STORE + $error->headers(), $error->body());
        }
        if ($error instanceof KelidException && $error->reason === 'busy') {
            $retry = $error->retryAfterSeconds ?? 2;

            return new HttpResult(429, HttpResult::NO_STORE + ['Retry-After' => (string) $retry], ['error' => 'rate_limited', 'retryAfterSeconds' => $retry]);
        }
        if ($error instanceof KelidException && $error->reason === 'config') {
            return HttpResult::noStore(400, ['error' => 'bad_request', 'message' => $error->getMessage()]);
        }

        return HttpResult::noStore(500, ['error' => 'internal']);
    }
}
