<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Numeric helpers that reproduce the exact semantics of the JavaScript numbers the Node drawing
 * code relies on (so a picture is identical pixel for pixel): `Math.round` (ties up), the
 * `Uint8ClampedArray` store (clamp, ties to even), the `Float32Array` store (single precision)
 * and 32-bit integer operators.
 */
final class Num
{
    private function __construct() {}

    /** JavaScript `Math.round`: nearest integer, ties toward +Infinity (PHP `round` rounds ties away from zero). */
    public static function round(float|int $value): int
    {
        // `floor(x + 0.5)` is wrong for 0.49999999999999994 (the sum rounds up to 1): compare the fraction instead.
        $floor = floor($value);

        return (int) (($value - $floor >= 0.5) ? $floor + 1 : $floor);
    }

    /** `Uint8ClampedArray` assignment: NaN is 0, clamped to 0..255, ties to even. */
    public static function byte(float|int $value): int
    {
        if (is_nan((float) $value) || $value <= 0) {
            return 0;
        }
        if ($value >= 255) {
            return 255;
        }
        $floor = (int) $value;
        $diff = $value - $floor;
        if ($diff < 0.5) {
            return $floor;
        }
        if ($diff > 0.5) {
            return $floor + 1;
        }

        return ($floor & 1) === 0 ? $floor : $floor + 1;
    }

    /** `Float32Array` assignment: the value rounded to single precision. */
    public static function f32(float|int $value): float
    {
        /** @var array{1: float} $unpacked */
        $unpacked = unpack('g', pack('g', $value));

        return $unpacked[1];
    }

    /**
     * Bulk `Float32Array` assignment (much cheaper per element than {@see f32()}).
     *
     * @param list<float|int> $values
     *
     * @return list<float>
     */
    public static function f32All(array $values): array
    {
        if ($values === []) {
            return [];
        }
        /** @var array<int, float> $unpacked */
        $unpacked = unpack('g*', pack('g*', ...$values));

        return array_values($unpacked);
    }

    /** JavaScript `Math.sign`. */
    public static function sign(float|int $value): int
    {
        return $value > 0 ? 1 : ($value < 0 ? -1 : 0);
    }

    /** JavaScript `x | 0` / `ToInt32` for values that fit a double. */
    public static function int32(float|int $value): int
    {
        if (is_float($value)) {
            if (!is_finite($value)) {
                return 0;
            }
            $value = (int) fmod($value >= 0 ? floor($value) : ceil($value), 4294967296.0);
        }
        $value &= 0xFFFFFFFF;

        return $value >= 0x80000000 ? $value - 0x100000000 : $value;
    }

    /** JavaScript `x >>> 0` (unsigned 32-bit). */
    public static function uint32(float|int $value): int
    {
        return self::int32($value) & 0xFFFFFFFF;
    }

    /** JavaScript `Math.imul`. */
    public static function imul(int $a, int $b): int
    {
        $aHigh = ($a >> 16) & 0xFFFF;
        $aLow = $a & 0xFFFF;
        $bHigh = ($b >> 16) & 0xFFFF;
        $bLow = $b & 0xFFFF;
        $high = (($aHigh * $bLow + $aLow * $bHigh) & 0xFFFF) << 16;

        return self::int32(($aLow * $bLow + $high) & 0xFFFFFFFF);
    }

    /** JavaScript `%` for floats (sign of the dividend), which PHP's `%` does not offer. */
    public static function mod(float|int $a, float|int $b): float
    {
        return fmod((float) $a, (float) $b);
    }

    public static function clamp(float|int $value, float|int $low, float|int $high): float|int
    {
        return $value < $low ? $low : ($value > $high ? $high : $value);
    }
}
