<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use Closure;

/**
 * Small drawing helpers on top of {@see Raster}.
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 */
final class Draw
{
    private function __construct() {}

    /**
     * Fills polygons into `$raster` through a tight, clipped frame (cheap for small shapes).
     *
     * @param list<list<Point>>         $contours
     * @param Rgb|Closure(int, int): Rgb $color
     */
    public static function polygons(Raster $raster, array $contours, array|Closure $color, float|int $opacity = 1): void
    {
        $minX = INF;
        $minY = INF;
        $maxX = -INF;
        $maxY = -INF;
        foreach ($contours as $contour) {
            foreach ($contour as $p) {
                $minX = min($minX, $p->x);
                $minY = min($minY, $p->y);
                $maxX = max($maxX, $p->x);
                $maxY = max($maxY, $p->y);
            }
        }
        if (!is_finite($minX) || !is_finite($maxX) || !is_finite($minY) || !is_finite($maxY)) {
            return;
        }
        $x0 = max(0, (int) floor($minX) - 1);
        $y0 = max(0, (int) floor($minY) - 1);
        $x1 = min($raster->width, (int) ceil($maxX) + 1);
        $y1 = min($raster->height, (int) ceil($maxY) + 1);
        if ($x1 <= $x0 || $y1 <= $y0) {
            return;
        }
        $raster->paint(
            Geometry::fillPolygons($contours, ['x0' => $x0, 'y0' => $y0, 'width' => $x1 - $x0, 'height' => $y1 - $y0]),
            $color,
            $opacity,
        );
    }

    /**
     * A straight anti-aliased line of `$width` pixels, walked along its major axis (much cheaper
     * than filling a thin rotated rectangle through a frame as large as the picture).
     *
     * @param Rgb $color
     */
    public static function line(Raster $raster, Point $from, Point $to, float|int $width, array $color, float|int $opacity): void
    {
        $dx = $to->x - $from->x;
        $dy = $to->y - $from->y;
        $horizontal = abs($dx) >= abs($dy);
        $major = $horizontal ? $dx : $dy;
        if (abs($major) < 1) {
            return;
        }
        $slope = ($horizontal ? $dy : $dx) / $major;
        // Distance across the line is the minor-axis distance times Fdlibm::cos(angle).
        $scale = 1 / sqrt(1 + $slope * $slope);
        $half = $width / 2 + 0.5;
        $steps = (int) abs(Num::round($major));
        $stepSign = Num::sign($major);
        $reach = (int) ceil($half / $scale);
        $rw = $raster->width;
        $rh = $raster->height;
        for ($step = 0; $step <= $steps; ++$step) {
            $major0 = ($horizontal ? $from->x : $from->y) + $step * $stepSign;
            $centre = ($horizontal ? $from->y : $from->x) + $step * $stepSign * $slope;
            $centreRounded = Num::round($centre);
            for ($offset = -$reach; $offset <= $reach; ++$offset) {
                $minor = $centreRounded + $offset;
                $coverage = min(1, $half - abs($minor - $centre) * $scale) * $opacity;
                if ($coverage <= 0) {
                    continue;
                }
                $x = Num::round($horizontal ? $major0 : $minor);
                $y = Num::round($horizontal ? $minor : $major0);
                if ($x < 0 || $y < 0 || $x >= $rw || $y >= $rh) {
                    continue;
                }
                $at = ($y * $rw + $x) * 4;
                $raster->data[$at] = Num::byte($raster->data[$at] * (1 - $coverage) + $color[0] * $coverage);
                $raster->data[$at + 1] = Num::byte($raster->data[$at + 1] * (1 - $coverage) + $color[1] * $coverage);
                $raster->data[$at + 2] = Num::byte($raster->data[$at + 2] * (1 - $coverage) + $color[2] * $coverage);
            }
        }
    }

    /**
     * Fills rows `$y0`..`$y1` with a colour that depends on the progress 0..1 down the band.
     *
     * @param Closure(float): Rgb $colorAt
     */
    public static function rows(Raster $raster, float|int $y0, float|int $y1, Closure $colorAt): void
    {
        $from = max(0, (int) floor($y0));
        $to = min($raster->height, (int) ceil($y1));
        for ($y = $from; $y < $to; ++$y) {
            $color = $colorAt(($y - $y0) / max(1, $y1 - $y0));
            $r = Num::byte($color[0]);
            $g = Num::byte($color[1]);
            $b = Num::byte($color[2]);
            for ($x = 0; $x < $raster->width; ++$x) {
                $at = ($y * $raster->width + $x) * 4;
                $raster->data[$at] = $r;
                $raster->data[$at + 1] = $g;
                $raster->data[$at + 2] = $b;
                $raster->data[$at + 3] = 255;
            }
        }
    }

    /**
     * Axis-aligned rectangle (cheap: no anti-aliasing, used for windows and stripes).
     *
     * @param Rgb $color
     */
    public static function rect(Raster $raster, float|int $x, float|int $y, float|int $width, float|int $height, array $color, float|int $opacity = 1): void
    {
        $x0 = max(0, Num::round($x));
        $y0 = max(0, Num::round($y));
        $x1 = min($raster->width, Num::round($x + $width));
        $y1 = min($raster->height, Num::round($y + $height));
        for ($py = $y0; $py < $y1; ++$py) {
            for ($px = $x0; $px < $x1; ++$px) {
                $at = ($py * $raster->width + $px) * 4;
                $raster->data[$at] = Num::byte($raster->data[$at] * (1 - $opacity) + $color[0] * $opacity);
                $raster->data[$at + 1] = Num::byte($raster->data[$at + 1] * (1 - $opacity) + $color[1] * $opacity);
                $raster->data[$at + 2] = Num::byte($raster->data[$at + 2] * (1 - $opacity) + $color[2] * $opacity);
                $raster->data[$at + 3] = 255;
            }
        }
    }

    /** @param Rgb $color */
    public static function disc(Raster $raster, float|int $x, float|int $y, float|int $radius, array $color, float|int $opacity = 1): void
    {
        self::polygons($raster, [Geometry::circlePoints($x, $y, $radius, $radius > 20 ? 40 : 20)], $color, $opacity);
    }
}
