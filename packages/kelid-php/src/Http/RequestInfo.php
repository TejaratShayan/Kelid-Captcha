<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

/** What the challenge endpoint needs to know about the client. */
final readonly class RequestInfo
{
    /**
     * @param string $ip the client address; see {@see ClientIp::resolve()}
     * @param string|null $userAgent lets a `checkbox` challenge notice that its answer comes from another client
     */
    public function __construct(
        public string $ip,
        public ?string $userAgent = null,
    ) {}
}
