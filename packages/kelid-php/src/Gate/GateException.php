<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Gate;

use RuntimeException;
use TejaratShayan\Kelid\Challenge\FailureReason;
use TejaratShayan\Kelid\Challenge\JsonCodec;
use TejaratShayan\Kelid\Challenge\Level;

/**
 * Thrown by {@see Gate::enforce()}, {@see Gate::challenge()} and {@see Gate::passOutOfBand()}
 * instead of letting a request through. Answer it with {@see self::$status}, {@see self::body()}
 * and {@see self::headers()} (the HTTP helpers in `Kelid\Http` already do). The body names the
 * level and a coarse reason, never which signal fired.
 */
final class GateException extends RuntimeException
{
    public readonly int $status;

    /**
     * @param Level|null $level `challenge_required`: what the client must solve before retrying
     * @param string|null $action `challenge_required`: the action to request the challenge for
     * @param FailureReason|null $reason `challenge_required`: present when a solution was refused
     *                                   (`expired` = fetch a fresh puzzle, nothing was judged)
     * @param int|float|null $retryAfterSeconds
     */
    public function __construct(
        public readonly GateErrorCode $errorCode,
        public readonly ?Level $level = null,
        public readonly ?string $action = null,
        public readonly ?FailureReason $reason = null,
        public readonly int|float|null $retryAfterSeconds = null,
    ) {
        parent::__construct($errorCode->value);
        $this->status = $errorCode->status();
    }

    /**
     * JSON body for the client, in the key order of the Node server.
     *
     * @return array<string, mixed>
     */
    public function body(): array
    {
        $body = ['error' => $this->errorCode->value];
        if ($this->level !== null) {
            $body['level'] = $this->level->value;
        }
        if ($this->action !== null) {
            $body['action'] = $this->action;
        }
        if ($this->reason !== null) {
            $body['reason'] = $this->reason->value;
        }
        if ($this->retryAfterSeconds !== null) {
            $body['retryAfterSeconds'] = $this->retryAfterSeconds;
        }

        return $body;
    }

    /** @return array<string, string> `Retry-After` when there is a wait. */
    public function headers(): array
    {
        if ($this->retryAfterSeconds === null) {
            return [];
        }

        return ['Retry-After' => is_float($this->retryAfterSeconds)
            ? JsonCodec::number($this->retryAfterSeconds)
            : (string) $this->retryAfterSeconds];
    }
}
