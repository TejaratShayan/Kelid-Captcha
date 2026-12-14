<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Exception;

use RuntimeException;
use Throwable;

/**
 * Thrown for infrastructure and configuration problems (never for a wrong answer). `$reason` is
 * `busy`, `config` or `store`; `$retryAfterSeconds` is set for `busy`.
 */
class KelidException extends RuntimeException
{
    public function __construct(
        string $message,
        public readonly string $reason = 'config',
        public readonly ?int $retryAfterSeconds = null,
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, 0, $previous);
    }
}
