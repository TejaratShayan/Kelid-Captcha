<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Exception;

/** The puzzle generator is saturated: retry after `retryAfterSeconds`. */
final class BusyException extends KelidException
{
    public function __construct(string $message = 'Puzzle generator is busy', int $retryAfterSeconds = 2)
    {
        parent::__construct($message, 'busy', $retryAfterSeconds);
    }
}
