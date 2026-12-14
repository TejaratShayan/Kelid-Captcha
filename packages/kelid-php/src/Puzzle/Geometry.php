<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Polygon rasterisation, noise and point helpers shared by every drawing routine.
 */
final class Geometry
{
    private const SUBROWS = 4;

    private function __construct() {}

    /**
     * Anti-aliased polygon fill (exact horizontal coverage, 4 sub-rows vertically) with the
     * non-zero winding rule, so overlapping glyph contours and self-intersecting stars fill as
     * expected. The frame is `x0, y0, width, height` in absolute coordinates.
     *
     * @param list<list<Point>>                                     $contours
     * @param array{x0: int, y0: int, width: int, height: int} $frame
     */
    public static function fillPolygons(array $contours, array $frame): Mask
    {
        $x0 = $frame['x0'];
        $y0 = $frame['y0'];
        $width = $frame['width'];
        $height = $frame['height'];
        $mask = new Mask($x0, $y0, $width, $height);
        $data = [];
        $subrows = self::SUBROWS;
        for ($row = 0; $row < $height; ++$row) {
            $coverage = $width > 0 ? array_fill(0, $width, 0.0) : [];
            for ($sub = 0; $sub < $subrows; ++$sub) {
                $y = $y0 + $row + ($sub + 0.5) / $subrows;
                /** @var list<array{float, int}> $crossings */
                $crossings = [];
                foreach ($contours as $contour) {
                    $count = count($contour);
                    for ($index = 0; $index < $count; ++$index) {
                        $p = $contour[$index];
                        $q = $contour[($index + 1) % $count];
                        if (($p->y <= $y && $q->y > $y) || ($q->y <= $y && $p->y > $y)) {
                            $crossings[] = [
                                $p->x + (($y - $p->y) * ($q->x - $p->x)) / ($q->y - $p->y),
                                $q->y > $p->y ? 1 : -1,
                            ];
                        }
                    }
                }
                usort($crossings, static fn(array $a, array $b): int => $a[0] <=> $b[0]);
                $winding = 0;
                $last = count($crossings) - 1;
                for ($index = 0; $index < $last; ++$index) {
                    $winding += $crossings[$index][1];
                    if ($winding === 0) {
                        continue;
                    }
                    $from = $crossings[$index][0] - $x0;
                    $to = $crossings[$index + 1][0] - $x0;
                    $first = max(0, (int) floor($from));
                    $lastPx = min($width - 1, (int) floor($to));
                    for ($px = $first; $px <= $lastPx; ++$px) {
                        $overlap = (float) (min($to, $px + 1) - max($from, $px));
                        if ($overlap > 0) {
                            $current = $coverage[$px];
                            // Whole quarter steps are exact in single precision; others are rounded.
                            $coverage[$px] = $overlap === 1.0 && $current * 4 === floor($current * 4)
                                ? $current + 0.25
                                : Num::f32($current + $overlap / $subrows);
                        }
                    }
                }
            }
            foreach ($coverage as $value) {
                $data[] = $value > 1.0 ? 1.0 : $value;
            }
        }
        $mask->data = $data;

        return $mask;
    }

    /**
     * Smooth value noise in [0, 1] (bilinear lattice with smoothstep), one value per pixel.
     *
     * @return list<float>
     */
    public static function smoothNoise(Rng $rng, int $width, int $height, int|float $cell): array
    {
        $gw = (int) ceil($width / $cell) + 2;
        $gh = (int) ceil($height / $cell) + 2;
        $lattice = [];
        for ($index = 0, $total = $gw * $gh; $index < $total; ++$index) {
            $lattice[] = $rng->float();
        }
        $lattice = Num::f32All($lattice);
        $out = [];
        for ($y = 0; $y < $height; ++$y) {
            $fy = $y / $cell;
            $gy = (int) floor($fy);
            $ty = $fy - $gy;
            $sy = $ty * $ty * (3 - 2 * $ty);
            $row = [];
            for ($x = 0; $x < $width; ++$x) {
                $fx = $x / $cell;
                $gx = (int) floor($fx);
                $tx = $fx - $gx;
                $sx = $tx * $tx * (3 - 2 * $tx);
                $a = $lattice[$gy * $gw + $gx];
                $b = $lattice[$gy * $gw + $gx + 1];
                $c = $lattice[($gy + 1) * $gw + $gx];
                $d = $lattice[($gy + 1) * $gw + $gx + 1];
                $row[] = $a + ($b - $a) * $sx + ($c - $a) * $sy + ($a - $b - $c + $d) * $sx * $sy;
            }
            array_push($out, ...Num::f32All($row));
        }

        return $out;
    }

    /**
     * Circle polygon (used for tabs, discs, rings).
     *
     * @return list<Point>
     */
    public static function circlePoints(float|int $cx, float|int $cy, float|int $radius, int $segments = 28): array
    {
        $points = [];
        for ($index = 0; $index < $segments; ++$index) {
            $angle = ($index / $segments) * M_PI * 2;
            $points[] = new Point($cx + Fdlibm::cos($angle) * $radius, $cy + Fdlibm::sin($angle) * $radius);
        }

        return $points;
    }

    /**
     * Rotates and scales a polygon around the origin, then moves it to (cx, cy).
     *
     * @param list<Point> $points
     *
     * @return list<Point>
     */
    public static function place(array $points, float|int $cx, float|int $cy, float|int $angle, float|int $scale): array
    {
        $cos = Fdlibm::cos($angle) * $scale;
        $sin = Fdlibm::sin($angle) * $scale;
        $out = [];
        foreach ($points as $p) {
            $out[] = new Point($cx + $p->x * $cos - $p->y * $sin, $cy + $p->x * $sin + $p->y * $cos);
        }

        return $out;
    }
}
