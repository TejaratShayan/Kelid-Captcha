<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

use JsonException;

/** Bounded JSON decoding of a request body (trust boundary). */
final class BodyDecoder
{
    /** Nesting deeper than this is refused: the documented bodies are two levels deep. */
    private const MAX_DEPTH = 32;

    private function __construct() {}

    /**
     * Decodes a JSON body. An empty body is an empty object (`{}`), as in the Node server.
     * Objects come back as associative arrays. A JSON array is returned as `false`, so that it
     * cannot be mistaken for `{}`; a scalar comes back as itself. None of those is an object.
     *
     * @throws BodyException when the body is over `$maxBytes` or is not valid JSON
     */
    public static function decode(string $raw, int $maxBytes): mixed
    {
        if (strlen($raw) > $maxBytes) {
            throw BodyException::tooLarge();
        }
        if ($raw === '') {
            return [];
        }
        try {
            $value = json_decode($raw, true, self::MAX_DEPTH, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw BodyException::malformed();
        }
        if ($value === [] && str_starts_with(ltrim($raw, " \t\r\n"), '[')) {
            return false;
        }

        return $value;
    }
}
