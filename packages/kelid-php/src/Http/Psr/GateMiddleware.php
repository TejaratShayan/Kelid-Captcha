<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http\Psr;

use LogicException;
use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\StreamFactoryInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use TejaratShayan\Kelid\Http\GateGuard;
use TejaratShayan\Kelid\Http\HttpOptions;
use TejaratShayan\Kelid\Risk\RiskOutcome;

/**
 * PSR-15 middleware that enforces the risk gate before the route handler runs. On success it adds
 * the {@see \TejaratShayan\Kelid\Gate\GateResult} to the request as the attribute `kelid` and calls
 * the handler; otherwise it answers 403 `{"error":"challenge_required","level":...,"action":...}`,
 * 429 with `Retry-After` when blocked, or 503, without calling the handler.
 *
 * The solution and signals are read from the parsed body when your framework parsed it
 * (`getParsedBody()`), otherwise from the JSON body (bounded by `HttpOptions::$maxBodyBytes`).
 */
final class GateMiddleware implements MiddlewareInterface
{
    /** Name of the request attribute that carries the `GateResult`. */
    public const ATTRIBUTE = 'kelid';

    /**
     * @param bool $recordOutcome report the outcome from the response status after the handler ran:
     *                            401, 403 and 422 are failures, anything else a success. Off by default;
     *                            call `Gate::recordOutcome()` yourself when "failure" is business logic.
     */
    public function __construct(
        private readonly GateGuard $guard,
        private readonly ResponseFactoryInterface $responses,
        private readonly StreamFactoryInterface $streams,
        private readonly HttpOptions $options = new HttpOptions(),
        private readonly bool $recordOutcome = false,
    ) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $parsed = $request->getParsedBody();
        $outcome = $this->guard->checkRequest(
            PsrBridge::toPlain($request, $this->options->maxBodyBytes, withBody: !is_array($parsed)),
            $this->options,
            is_array($parsed) ? $parsed : null,
        );
        if ($outcome->result === null || $outcome->request === null) {
            if ($outcome->response === null) {
                throw new LogicException('A refused outcome carries a response');
            }

            return PsrBridge::toResponse($outcome->response, $this->responses, $this->streams);
        }
        $response = $handler->handle($request->withAttribute(self::ATTRIBUTE, $outcome->result));
        if ($this->recordOutcome) {
            $failed = in_array($response->getStatusCode(), [401, 403, 422], true);
            $this->guard->gate->recordOutcome($outcome->request, $failed ? RiskOutcome::Failure : RiskOutcome::Success);
        }

        return $response;
    }
}
