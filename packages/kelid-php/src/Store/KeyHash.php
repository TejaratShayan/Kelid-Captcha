<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store;

/** Hashing of identifiers inside store keys, identical to the Node server (so one store can be shared). */
final class KeyHash
{
    private function __construct() {}

    /** First 24 hex digits of the SHA-256: the store never sees a raw address or identifier. */
    public static function of(string $value): string
    {
        return substr(hash('sha256', $value), 0, 24);
    }
}
