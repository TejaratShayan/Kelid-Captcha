<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http\Psr;

use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\StreamFactoryInterface;
use TejaratShayan\Kelid\Http\HttpResult;
use TejaratShayan\Kelid\Http\PlainRequest;

/**
 * Conversions between PSR-7 messages and the framework-free request and response of Kelid.
 *
 * @internal
 */
final class PsrBridge
{
    private function __construct() {}

    /**
     * The request as {@see PlainRequest}. A body is read (bounded) only when `$withBody` is set and
     * the announced or known size is within `$maxBodyBytes`.
     */
    public static function toPlain(ServerRequestInterface $request, int $maxBodyBytes, bool $withBody = true): PlainRequest
    {
        $headers = [];
        foreach ($request->getHeaders() as $name => $lines) {
            $headers[(string) $name] = array_values($lines);
        }
        $remote = $request->getServerParams()['REMOTE_ADDR'] ?? null;
        $declared = null;
        $length = $request->getHeaderLine('Content-Length');
        if (preg_match('/^\d{1,15}$/D', $length) === 1) {
            $declared = (int) $length;
        }
        $size = $request->getBody()->getSize();
        if ($size !== null && ($declared === null || $size > $declared)) {
            $declared = $size;
        }

        return new PlainRequest(
            $request->getMethod(),
            $headers,
            is_string($remote) ? $remote : null,
            $withBody && ($declared === null || $declared <= $maxBodyBytes) ? self::readBody($request, $maxBodyBytes) : '',
            $declared,
        );
    }

    /**
     * Reads at most `$maxBytes + 1` bytes of the body (enough to notice that it is too big, never
     * more), and leaves the stream rewound for whoever handles the request next.
     */
    public static function readBody(ServerRequestInterface $request, int $maxBytes): string
    {
        $stream = $request->getBody();
        if ($stream->isSeekable()) {
            $stream->rewind();
        }
        $data = '';
        $limit = $maxBytes + 1;
        while (strlen($data) < $limit && !$stream->eof()) {
            $chunk = $stream->read(min(8192, $limit - strlen($data)));
            if ($chunk === '') {
                break;
            }
            $data .= $chunk;
        }
        if ($stream->isSeekable()) {
            $stream->rewind();
        }

        return $data;
    }

    public static function toResponse(HttpResult $result, ResponseFactoryInterface $responses, StreamFactoryInterface $streams): ResponseInterface
    {
        $response = $responses->createResponse($result->status);
        foreach ($result->responseHeaders() as $name => $value) {
            $response = $response->withHeader($name, $value);
        }

        return $response->withBody($streams->createStream($result->json()));
    }
}
