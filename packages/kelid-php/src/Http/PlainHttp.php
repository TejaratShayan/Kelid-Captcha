<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

/**
 * Kelid over plain PHP (FPM, Apache mod_php, the built-in server): no framework and no PSR package.
 *
 * ```php
 * // /kelid/challenge.php
 * PlainHttp::serveChallenge(new ChallengeEndpoint($gate, new HttpOptions(trustProxy: true)));
 * ```
 *
 * and for a protected route:
 *
 * ```php
 * $outcome = $guard->checkRequest(PlainHttp::fromGlobals());
 * if (!$outcome->isAllowed()) { PlainHttp::emit($outcome->response); exit; }
 * ```
 */
final class PlainHttp
{
    private function __construct() {}

    /**
     * Reads the current request. The body is read with a bound of `$maxBodyBytes + 1` bytes (so an
     * oversized body is noticed but never buffered); when the client announces a larger
     * `Content-Length` the body is not read at all.
     *
     * @param array<string, mixed>|null $server the `$_SERVER` array (default: the superglobal)
     * @param string $input where the body is read from (default `php://input`)
     */
    public static function fromGlobals(int $maxBodyBytes = 65_536, ?array $server = null, string $input = 'php://input'): PlainRequest
    {
        $server ??= $_SERVER;
        $headers = [];
        foreach ($server as $key => $value) {
            if (!is_string($value)) {
                continue;
            }
            if (str_starts_with($key, 'HTTP_')) {
                $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = $value;
            } elseif ($key === 'CONTENT_TYPE' || $key === 'CONTENT_LENGTH') {
                $headers[strtolower(str_replace('_', '-', $key))] = $value;
            }
        }
        $declared = null;
        if (isset($headers['content-length']) && preg_match('/^\d{1,15}$/D', $headers['content-length']) === 1) {
            $declared = (int) $headers['content-length'];
        }
        $body = '';
        if ($declared === null || $declared <= $maxBodyBytes) {
            $handle = @fopen($input, 'rb');
            if ($handle !== false) {
                $read = stream_get_contents($handle, $maxBodyBytes + 1);
                fclose($handle);
                $body = $read === false ? '' : $read;
            }
        }
        $method = $server['REQUEST_METHOD'] ?? 'GET';
        $remote = $server['REMOTE_ADDR'] ?? null;

        return new PlainRequest(
            is_string($method) ? strtoupper($method) : 'GET',
            $headers,
            is_string($remote) ? $remote : null,
            $body,
            $declared,
        );
    }

    /** Sends the response: status, headers (`Content-Type: application/json`) and the JSON body. */
    public static function emit(HttpResult $result): void
    {
        if (!headers_sent()) {
            http_response_code($result->status);
            foreach ($result->responseHeaders() as $name => $value) {
                header($name . ': ' . $value, true);
            }
        }
        echo $result->json();
    }

    /** Serves `POST /kelid/challenge` for the current request and sends the answer. */
    public static function serveChallenge(ChallengeEndpoint $endpoint): void
    {
        self::emit($endpoint->handleRequest(self::fromGlobals($endpoint->options->maxBodyBytes)));
    }
}
