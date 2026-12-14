<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

/**
 * The parts of an HTTP request Kelid reads, with no framework behind them. Build one from the PHP
 * superglobals with {@see PlainHttp::fromGlobals()}, from a PSR-7 request (see `Http\Psr`), or by
 * hand in a test.
 */
final readonly class PlainRequest
{
    /** @var array<string, string> header values by lower-case name; repeated headers are joined with a comma */
    public array $headers;

    /**
     * @param array<string, string|list<string>> $headers header name (any case) to value or lines
     * @param string|null $remoteAddr address of the connection (`REMOTE_ADDR`)
     * @param string $body the raw body, read with a bound (never more than the limit plus one byte)
     * @param int|null $declaredLength the `Content-Length` the client announced, when known
     */
    public function __construct(
        public string $method,
        array $headers = [],
        public ?string $remoteAddr = null,
        public string $body = '',
        public ?int $declaredLength = null,
    ) {
        $normalised = [];
        foreach ($headers as $name => $value) {
            $key = strtolower((string) $name);
            $line = is_array($value) ? implode(',', $value) : $value;
            $normalised[$key] = isset($normalised[$key]) ? $normalised[$key] . ',' . $line : $line;
        }
        $this->headers = $normalised;
    }

    /** One header value (case-insensitive name), or null. */
    public function header(string $name): ?string
    {
        return $this->headers[strtolower($name)] ?? null;
    }

    public function isJson(): bool
    {
        $type = $this->header('content-type');

        return $type !== null && stripos($type, 'json') !== false;
    }
}
