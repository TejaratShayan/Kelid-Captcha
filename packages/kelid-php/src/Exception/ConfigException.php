<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Exception;

/** Invalid configuration, detected at start-up (or on a request that cannot be served as configured). */
final class ConfigException extends KelidException
{
    public function __construct(string $message)
    {
        parent::__construct($message, 'config');
    }
}
