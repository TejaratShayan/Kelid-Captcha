<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Colour helpers. An RGB colour is a three element list `[r, g, b]` of numbers (0..255, not
 * necessarily integers: they are rounded when written into a {@see Raster}).
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 */
final class Color
{
    public const WHITE = [255, 255, 255];
    public const BLACK = [0, 0, 0];

    private function __construct() {}

    /**
     * HSL (h in degrees, s and l in 0..1) to RGB.
     *
     * @return Rgb
     */
    public static function hsl(float|int $h, float|int $s, float|int $l): array
    {
        $hue = ((fmod(fmod((float) $h, 360.0) + 360.0, 360.0))) / 360.0;
        $q = $l < 0.5 ? $l * (1 + $s) : $l + $s - $l * $s;
        $p = 2 * $l - $q;
        $channel = static function (float $offset) use ($hue, $p, $q): int {
            $t = $hue + $offset;
            if ($t < 0) {
                $t += 1;
            }
            if ($t > 1) {
                $t -= 1;
            }
            $value = $t < 1 / 6
                ? $p + ($q - $p) * 6 * $t
                : ($t < 1 / 2
                    ? $q
                    : ($t < 2 / 3
                        ? $p + ($q - $p) * (2 / 3 - $t) * 6
                        : $p));

            return Num::round($value * 255);
        };

        return [$channel(1 / 3), $channel(0.0), $channel(-1 / 3)];
    }

    /**
     * Linear mix of two colours (`amount` 0 = a, 1 = b).
     *
     * @param Rgb $a
     * @param Rgb $b
     *
     * @return Rgb
     */
    public static function mix(array $a, array $b, float|int $amount): array
    {
        return [
            $a[0] + ($b[0] - $a[0]) * $amount,
            $a[1] + ($b[1] - $a[1]) * $amount,
            $a[2] + ($b[2] - $a[2]) * $amount,
        ];
    }

    /**
     * @param Rgb $color
     *
     * @return Rgb
     */
    public static function lighter(array $color, float|int $amount): array
    {
        return self::mix($color, self::WHITE, $amount);
    }

    /**
     * @param Rgb $color
     *
     * @return Rgb
     */
    public static function darker(array $color, float|int $amount): array
    {
        return self::mix($color, self::BLACK, $amount);
    }
}
