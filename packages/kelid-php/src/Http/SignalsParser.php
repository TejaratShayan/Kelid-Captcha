<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Support\Utf16;

/**
 * Validates the untrusted `kelidSignals` of an HTTP request body (trust boundary). Drops fields of
 * the wrong type or size instead of crashing downstream hashing or scoring.
 */
final class SignalsParser
{
    private function __construct() {}

    public static function parse(mixed $raw): ?ClientSignals
    {
        if (!is_array($raw) || ($raw !== [] && array_is_list($raw))) {
            return null;
        }
        $deviceId = $raw['deviceId'] ?? null;
        $deviceId = is_string($deviceId) && $deviceId !== '' && Utf16::length($deviceId) <= 128 ? $deviceId : null;
        $fillTimeMs = $raw['fillTimeMs'] ?? null;
        $fillTimeMs = (is_int($fillTimeMs) || (is_float($fillTimeMs) && is_finite($fillTimeMs)))
            && $fillTimeMs >= 0 && $fillTimeMs <= 86_400_000 ? $fillTimeMs : null;
        $webdriver = self::flag($raw, 'webdriver');
        $untrusted = self::flag($raw, 'untrusted');
        $tampered = self::flag($raw, 'tampered');
        $hidden = self::flag($raw, 'hidden');
        $jsOk = self::flag($raw, 'jsOk');
        if ($deviceId === null && $fillTimeMs === null && $webdriver === null && $untrusted === null
            && $tampered === null && $hidden === null && $jsOk === null) {
            return null;
        }

        return new ClientSignals($deviceId, $fillTimeMs, $webdriver, $untrusted, $tampered, $hidden, $jsOk);
    }

    /** @param array<array-key, mixed> $raw */
    private static function flag(array $raw, string $key): ?bool
    {
        $value = $raw[$key] ?? null;

        return is_bool($value) ? $value : null;
    }
}
