<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Exception;

use Throwable;

/** The store backend failed or is unavailable. The message never contains secrets. */
final class StoreException extends KelidException
{
    public function __construct(string $message, ?Throwable $previous = null)
    {
        parent::__construct($message, 'store', null, $previous);
    }
}
