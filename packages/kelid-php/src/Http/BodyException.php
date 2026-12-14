<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

use RuntimeException;

/** A request body that is too large or not JSON. Carries the response to send. */
final class BodyException extends RuntimeException
{
    private function __construct(public readonly bool $tooLarge)
    {
        parent::__construct($tooLarge ? 'Request body too large' : 'Request body is not valid JSON');
    }

    public static function tooLarge(): self
    {
        return new self(true);
    }

    public static function malformed(): self
    {
        return new self(false);
    }

    public function toResult(): HttpResult
    {
        return HttpResult::noStore(
            $this->tooLarge ? 413 : 400,
            ['error' => $this->tooLarge ? 'payload_too_large' : 'bad_request'],
        );
    }
}
