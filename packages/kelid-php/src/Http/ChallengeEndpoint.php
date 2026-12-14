<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Gate\Gate;
use TejaratShayan\Kelid\Gate\GateChallengeRequest;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Support\Utf16;
use Throwable;

/**
 * `POST /kelid/challenge` without a framework: validates the body (`{ action, level?, avoid?,
 * deviceId?, accessible? }`) and returns the response to send. With a {@see Gate} the request is
 * rate limited per IP, network prefix and device; with a bare {@see Kelid} it is not (rate limit
 * it yourself).
 *
 * Every field is checked at this trust boundary; an invalid one is answered with 400 and a short
 * message, never passed on. The body is size-bounded before it is decoded.
 */
final class ChallengeEndpoint
{
    public readonly HttpOptions $options;

    public function __construct(
        private readonly Kelid|Gate $source,
        ?HttpOptions $options = null,
    ) {
        $this->options = $options ?? new HttpOptions();
    }

    /**
     * The whole route: method, body size, JSON, client address, validation, challenge.
     * Anything but `POST` is answered with 405.
     */
    public function handleRequest(PlainRequest $request): HttpResult
    {
        if ($request->method !== 'POST') {
            return new HttpResult(405, HttpResult::NO_STORE + ['Allow' => 'POST'], ['error' => 'method_not_allowed']);
        }
        $max = $this->options->maxBodyBytes;
        if ($request->declaredLength !== null && $request->declaredLength > $max) {
            return BodyException::tooLarge()->toResult();
        }
        try {
            $body = BodyDecoder::decode($request->body, $max);
        } catch (BodyException $error) {
            return $error->toResult();
        }

        return $this->handle($body, new RequestInfo(
            ClientIp::resolve($request->header('x-forwarded-for'), $request->remoteAddr, $this->options->trustProxy),
            $request->header('user-agent'),
        ));
    }

    /**
     * Validates a decoded body and issues the challenge.
     *
     * @param mixed $body the decoded JSON (`json_decode($raw, true)`); an empty array counts as `{}`
     */
    public function handle(mixed $body, RequestInfo $request): HttpResult
    {
        if (!is_array($body) || ($body !== [] && array_is_list($body))) {
            return self::bad('JSON object expected');
        }
        $action = $body['action'] ?? null;
        if (!is_string($action) || $action === '' || Utf16::length($action) > 128) {
            return self::bad('action is required');
        }
        if ($this->options->actions !== null && !in_array($action, $this->options->actions, true)) {
            return self::bad('unknown action');
        }
        $avoid = null;
        if (array_key_exists('avoid', $body)) {
            $avoid = is_string($body['avoid']) ? PuzzleType::tryFrom($body['avoid']) : null;
            if ($avoid === null) {
                return self::bad('invalid avoid');
            }
        }
        $level = null;
        if (array_key_exists('level', $body)) {
            $level = is_string($body['level']) ? Level::tryFrom($body['level']) : null;
            if ($level === null) {
                return self::bad('invalid level');
            }
        }
        $deviceId = null;
        if (array_key_exists('deviceId', $body)) {
            $deviceId = $body['deviceId'];
            // Empty is refused like in the signals parser: it would bind every such client to one shared `dev:`.
            if (!is_string($deviceId) || $deviceId === '' || Utf16::length($deviceId) > 128) {
                return self::bad('invalid deviceId');
            }
        }
        $accessible = false;
        if (array_key_exists('accessible', $body)) {
            if (!is_bool($body['accessible'])) {
                return self::bad('invalid accessible');
            }
            $accessible = $body['accessible'];
        }

        try {
            $challenge = $this->source instanceof Gate
                ? $this->source->challenge(new GateChallengeRequest($action, $request->ip, $deviceId, $avoid, $level, $accessible, $request->userAgent))
                : $this->source->challenge(new ChallengeRequest(
                    action: $action,
                    bindTo: $deviceId !== null ? 'dev:' . $deviceId : 'ip:' . $request->ip,
                    avoid: $avoid,
                    level: $level,
                    accessible: $accessible,
                ));

            return HttpResult::noStore(200, $challenge->toArray());
        } catch (Throwable $error) {
            $result = ErrorMapper::toResult($error);
            if ($result->status === 500 && $this->options->onError !== null) {
                ($this->options->onError)($error);
            }

            return $result;
        }
    }

    private static function bad(string $message): HttpResult
    {
        return HttpResult::noStore(400, ['error' => 'bad_request', 'message' => $message]);
    }
}
