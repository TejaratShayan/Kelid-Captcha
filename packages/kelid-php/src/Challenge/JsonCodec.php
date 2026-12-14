<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

use JsonException;
use JsonSerializable;

/**
 * JSON encoding with the number and string format of JavaScript's `JSON.stringify`, so that
 * a value signed in PHP has exactly the bytes a Node server would sign (shared stores, golden
 * vectors). Integral floats print as integers (`5.0` is `5`), exponents use the JS form
 * (`1e-7`, `1e+21`), `/` and non-ASCII are not escaped, and key order is preserved.
 */
final class JsonCodec
{
    private function __construct() {}

    public static function encode(mixed $value): string
    {
        if ($value === null) {
            return 'null';
        }
        if (is_bool($value)) {
            return $value ? 'true' : 'false';
        }
        if (is_int($value)) {
            return (string) $value;
        }
        if (is_float($value)) {
            return self::number($value);
        }
        if (is_string($value)) {
            return self::string($value);
        }
        if (is_array($value)) {
            if (array_is_list($value)) {
                return '[' . implode(',', array_map(self::encode(...), $value)) . ']';
            }
            $parts = [];
            foreach ($value as $key => $item) {
                $parts[] = self::string((string) $key) . ':' . self::encode($item);
            }

            return '{' . implode(',', $parts) . '}';
        }
        if ($value instanceof JsonSerializable) {
            return self::encode($value->jsonSerialize());
        }
        throw new JsonException('Unsupported value for JSON encoding');
    }

    /** `Number.prototype.toString` for a finite double (non-finite values are `null`, like JSON.stringify). */
    public static function number(float $value): string
    {
        if (!is_finite($value)) {
            return 'null';
        }
        if ($value === 0.0) {
            return '0';
        }
        $abs = abs($value);
        $sign = $value < 0 ? '-' : '';
        // Shortest round-trip digits, as "d.dddE+x".
        $repr = sprintf('%.17e', $abs);
        $shortest = null;
        for ($precision = 0; $precision <= 16; ++$precision) {
            $candidate = sprintf('%.' . $precision . 'e', $abs);
            if ((float) $candidate === $abs) {
                $shortest = $candidate;
                break;
            }
        }
        $repr = $shortest ?? $repr;
        [$mantissa, $exponent] = explode('e', $repr);
        $digits = str_replace('.', '', $mantissa);
        $digits = rtrim($digits, '0');
        if ($digits === '') {
            $digits = '0';
        }
        $n = (int) $exponent + 1; // position of the decimal point relative to the digits
        $k = strlen($digits);
        if ($k <= $n && $n <= 21) {
            return $sign . $digits . str_repeat('0', $n - $k);
        }
        if (0 < $n && $n <= 21) {
            return $sign . substr($digits, 0, $n) . '.' . substr($digits, $n);
        }
        if (-6 < $n && $n <= 0) {
            return $sign . '0.' . str_repeat('0', -$n) . $digits;
        }
        $e = $n - 1;
        $expo = ($e < 0 ? '-' : '+') . abs($e);
        if ($k === 1) {
            return $sign . $digits . 'e' . $expo;
        }

        return $sign . $digits[0] . '.' . substr($digits, 1) . 'e' . $expo;
    }

    private static function string(string $value): string
    {
        $encoded = json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_LINE_TERMINATORS | JSON_INVALID_UTF8_SUBSTITUTE);
        if ($encoded === false) {
            throw new JsonException('Invalid string for JSON encoding');
        }

        return $encoded;
    }
}
