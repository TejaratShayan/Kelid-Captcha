<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Families;

use TejaratShayan\Kelid\Puzzle\Color;
use TejaratShayan\Kelid\Puzzle\Draw;
use TejaratShayan\Kelid\Puzzle\Fdlibm;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;

/**
 * Building blocks shared by the scene painters.
 *
 * @internal
 */
final class Shared
{
    private function __construct() {}

    /**
     * A closed wobbly outline: a circle whose radius is modulated by two random harmonics.
     *
     * @return list<Point>
     */
    public static function wobble(Rng $rng, float|int $cx, float|int $cy, float|int $radius, int $points = 44): array
    {
        $a = $rng->between(0.12, 0.28);
        $b = $rng->between(0.05, 0.14);
        $pa = $rng->between(0, M_PI * 2);
        $pb = $rng->between(0, M_PI * 2);
        $ka = $rng->int(2, 4);
        $kb = $rng->int(4, 7);
        $out = [];
        for ($index = 0; $index < $points; ++$index) {
            $t = ($index / $points) * M_PI * 2;
            $r = $radius * (1 + $a * Fdlibm::sin($ka * $t + $pa) + $b * Fdlibm::sin($kb * $t + $pb));
            $out[] = new Point($cx + Fdlibm::cos($t) * $r, $cy + Fdlibm::sin($t) * $r);
        }

        return $out;
    }

    /**
     * A ridge: a sine-sum polyline closed down to the bottom edge.
     *
     * @param array{int|float, int|float, int|float} $color
     */
    public static function ridge(Raster $raster, Rng $rng, float|int $base, float|int $amplitude, array $color, float|int $jag = 0): void
    {
        $f1 = $rng->between(0.01, 0.025);
        $f2 = $rng->between(0.03, 0.06);
        $p1 = $rng->between(0, M_PI * 2);
        $p2 = $rng->between(0, M_PI * 2);
        $points = [];
        for ($x = 0; $x <= $raster->width + 6; $x += 6) {
            $points[] = new Point(
                $x,
                $base
                    + $amplitude * Fdlibm::sin($x * $f1 + $p1)
                    + $amplitude * 0.35 * Fdlibm::sin($x * $f2 + $p2)
                    + ($jag > 0 ? $rng->between(-$jag, $jag) : 0),
            );
        }
        $points[] = new Point($raster->width + 6, $raster->height);
        $points[] = new Point(0, $raster->height);
        Draw::polygons($raster, [$points], $color);
    }

    /** A cluster of white puffs. The puff count is re-drawn on every pass, as in the reference. */
    public static function cloud(Raster $raster, Rng $rng, float|int $x, float|int $y, float|int $size, float|int $opacity): void
    {
        for ($puff = 0; $puff < $rng->int(4, 6); ++$puff) {
            Draw::disc(
                $raster,
                $x + $rng->between(-1, 1) * $size,
                $y + $rng->between(-0.25, 0.25) * $size,
                $size * $rng->between(0.35, 0.6),
                Color::WHITE,
                $opacity,
            );
        }
    }

    /**
     * A triangle or any small polygon from coordinate pairs.
     *
     * @param list<array{float|int, float|int}> $pairs
     *
     * @return list<Point>
     */
    public static function poly(array $pairs): array
    {
        return array_map(static fn(array $p): Point => new Point($p[0], $p[1]), $pairs);
    }
}
