<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

use TejaratShayan\Kelid\Challenge\JsonCodec;

/** A framework-free response: status, headers and a JSON object body. */
final readonly class HttpResult
{
    /** Challenges and refusals must never be cached by a browser or a proxy. */
    public const NO_STORE = ['Cache-Control' => 'no-store'];

    /**
     * @param array<string, string> $headers
     * @param array<string, mixed> $body the JSON object to send
     */
    public function __construct(
        public int $status,
        public array $headers,
        public array $body,
    ) {}

    /** @param array<string, mixed> $body */
    public static function noStore(int $status, array $body): self
    {
        return new self($status, self::NO_STORE, $body);
    }

    /** The body as JSON, formatted like the Node server's `JSON.stringify`. */
    public function json(): string
    {
        return JsonCodec::encode($this->body);
    }

    /**
     * The headers to send: `Content-Type` first, then {@see self::$headers}.
     *
     * @return array<string, string>
     */
    public function responseHeaders(): array
    {
        return ['Content-Type' => 'application/json; charset=utf-8'] + $this->headers;
    }
}
