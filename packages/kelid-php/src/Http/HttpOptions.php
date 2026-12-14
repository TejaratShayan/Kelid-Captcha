<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

use Closure;
use InvalidArgumentException;
use Throwable;

/** Settings shared by the challenge endpoint and the gate guard of every HTTP integration. */
final readonly class HttpOptions
{
    /**
     * @param bool $trustProxy trust `X-Forwarded-For` (its right-most entry). Enable only behind a
     *                         proxy you control that overwrites the header; otherwise a client can
     *                         pick its own address and defeat every per-address limit.
     * @param int $maxBodyBytes largest request body that is read and decoded (default 64 KiB)
     * @param list<string>|null $actions the actions a browser may request a challenge for; anything
     *                                   else is refused (400). `null`: any non-empty action of at
     *                                   most 128 characters.
     * @param (Closure(Throwable): void)|null $onError receives unexpected errors (logging); the
     *                                                 client only ever sees `{"error":"internal"}`
     */
    public function __construct(
        public bool $trustProxy = false,
        public int $maxBodyBytes = 65_536,
        public ?array $actions = null,
        public ?Closure $onError = null,
    ) {
        if ($maxBodyBytes < 1) {
            throw new InvalidArgumentException('maxBodyBytes must be at least 1');
        }
    }
}
