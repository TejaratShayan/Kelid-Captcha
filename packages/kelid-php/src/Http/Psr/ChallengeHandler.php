<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http\Psr;

use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\StreamFactoryInterface;
use Psr\Http\Server\RequestHandlerInterface;
use TejaratShayan\Kelid\Http\ChallengeEndpoint;

/**
 * PSR-15 request handler for `POST /kelid/challenge`. Mount it on the route of your PSR-15
 * framework (Slim, Mezzio, Laminas, a PSR bridge, ...). Needs `psr/http-server-handler` and a
 * PSR-17 factory (`nyholm/psr7`, `guzzlehttp/psr7`, ...).
 *
 * The body is bounded before it is decoded (`HttpOptions::$maxBodyBytes`, default 64 KiB; a larger
 * `Content-Length` is refused without reading anything), and `X-Forwarded-For` is honoured only
 * with `HttpOptions::$trustProxy`.
 */
final class ChallengeHandler implements RequestHandlerInterface
{
    public function __construct(
        private readonly ChallengeEndpoint $endpoint,
        private readonly ResponseFactoryInterface $responses,
        private readonly StreamFactoryInterface $streams,
    ) {}

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $plain = PsrBridge::toPlain($request, $this->endpoint->options->maxBodyBytes);

        return PsrBridge::toResponse($this->endpoint->handleRequest($plain), $this->responses, $this->streams);
    }
}
