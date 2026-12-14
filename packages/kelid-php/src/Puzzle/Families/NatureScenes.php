<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Families;

use TejaratShayan\Kelid\Puzzle\Color;
use TejaratShayan\Kelid\Puzzle\Draw;
use TejaratShayan\Kelid\Puzzle\Fdlibm;
use TejaratShayan\Kelid\Puzzle\Geometry;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;

/**
 * The landscape and sky based background families (hills, skylines, sea, space, mountains ...).
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 *
 * @internal
 */
final class NatureScenes
{
    private function __construct() {}

    /**
     * Sky, sun or moon with a glow, clouds, layered hills and a few pines.
     *
     * @param list<Rgb> $palette
     */
    public static function landscape(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $night = $rng->chance(0.3);
        [$p0, $p1, $p2, $p3] = $palette;
        $top = $night ? Color::darker($p0, 0.75) : Color::lighter($p0, 0.2);
        $bottom = $night ? Color::darker($p1, 0.35) : Color::lighter($p1, 0.55);
        Draw::rows($raster, 0, $height * 0.75, static fn(float $t): array => Color::mix($top, $bottom, $t));
        $ground = Color::darker($p2, 0.3);
        Draw::rows($raster, $height * 0.75, $height, static fn(float $t): array => $ground);
        $sunX = $rng->between($width * 0.15, $width * 0.85);
        $sunY = $rng->between($height * 0.15, $height * 0.4);
        $sun = $night ? [236, 236, 220] : [255, 236, 170];
        Draw::disc($raster, $sunX, $sunY, $rng->between(40, 56), $sun, 0.14);
        Draw::disc($raster, $sunX, $sunY, $rng->between(26, 34), $sun, 0.28);
        Draw::disc($raster, $sunX, $sunY, $rng->between(12, 19), $sun, 0.95);
        if ($night) {
            $noise = $rng->pixelNoise();
            for ($star = 0; $star < 50; ++$star) {
                Draw::disc($raster, $noise() * $width, $noise() * $height * 0.55, 0.5 + $noise(), [255, 255, 235], 0.9);
            }
        } else {
            // The cloud count is re-drawn on every pass, as in the reference.
            for ($index = 0; $index < $rng->int(2, 4); ++$index) {
                Shared::cloud(
                    $raster,
                    $rng,
                    $rng->between(20, $width - 20),
                    $rng->between(10, $height * 0.35),
                    $rng->between(14, 26),
                    0.55,
                );
            }
        }
        $layers = $rng->int(3, 4);
        $colors = [$p2, $p3, $p1, $p0];
        for ($layer = 0; $layer < $layers; ++$layer) {
            $base = $height * (0.5 + ($layer / $layers) * 0.38);
            $color = Color::darker(
                Color::mix($colors[$layer], $bottom, ($layers - $layer - 1) * 0.18),
                $layer * 0.1,
            );
            Shared::ridge($raster, $rng, $base, $rng->between(8, 20), $color, 0);
        }
        // Pines on the front hill.
        for ($index = 0; $index < $rng->int(6, 11); ++$index) {
            $x = $rng->between(6, $width - 6);
            $base = $rng->between($height * 0.82, $height - 4);
            $size = $rng->between(10, 20);
            $tree = Color::darker($p3, $rng->between(0.45, 0.65));
            for ($tier = 0; $tier < 3; ++$tier) {
                $y = $base - $tier * $size * 0.35;
                Draw::polygons($raster, [Shared::poly([
                    [$x - $size * (0.5 - $tier * 0.12), $y],
                    [$x + $size * (0.5 - $tier * 0.12), $y],
                    [$x, $y - $size * 0.7],
                ])], $tree);
            }
        }
    }

    /**
     * A city skyline at dusk or night: two rows of buildings, lit windows, antennas.
     *
     * @param list<Rgb> $palette
     */
    public static function skyline(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        [$p0, $p1, $p2] = $palette;
        $night = $rng->chance(0.55);
        $top = $night ? Color::darker($p0, 0.7) : Color::lighter($p0, 0.1);
        $bottom = $night ? Color::darker($p1, 0.2) : Color::lighter($p1, 0.5);
        Draw::rows($raster, 0, $height, static fn(float $t): array => Color::mix($top, $bottom, $t));
        if ($night) {
            $noise = $rng->pixelNoise();
            for ($star = 0; $star < 40; ++$star) {
                Draw::disc($raster, $noise() * $width, $noise() * $height * 0.4, 0.5 + $noise() * 0.6, Color::WHITE, 0.8);
            }
        }
        Draw::disc(
            $raster,
            $rng->between(40, $width - 40),
            $rng->between(20, $height * 0.3),
            $rng->between(12, 20),
            [250, 240, 200],
            0.9,
        );
        $rows = [
            ['color' => Color::mix($bottom, $p2, 0.35), 'windows' => false, 'low' => 0.32, 'high' => 0.62],
            ['color' => Color::darker($p2, $night ? 0.75 : 0.55), 'windows' => true, 'low' => 0.2, 'high' => 0.52],
        ];
        foreach ($rows as $row) {
            $x = $rng->between(-10, 4);
            while ($x < $width) {
                $w = $rng->between(22, 46);
                $h = $rng->between($row['low'], $row['high']) * $height;
                Draw::rect($raster, $x, $height - $h, $w, $h + 2, $row['color']);
                if ($rng->chance(0.35)) {
                    Draw::polygons($raster, [Shared::poly([
                        [$x + $w * 0.45, $height - $h],
                        [$x + $w * 0.55, $height - $h],
                        [$x + $w * 0.5, $height - $h - $rng->between(8, 18)],
                    ])], $row['color']);
                }
                if ($row['windows']) {
                    $lit = $night ? [255, 214, 120] : Color::lighter($p0, 0.6);
                    for ($wy = $height - $h + 6; $wy < $height - 6; $wy += 9) {
                        for ($wx = $x + 4; $wx < $x + $w - 6; $wx += 8) {
                            if ($rng->chance($night ? 0.5 : 0.7)) {
                                Draw::rect($raster, $wx, $wy, 4, 5, $lit, $night ? 0.95 : 0.55);
                            }
                        }
                    }
                }
                $x += $w + $rng->between(0, 4);
            }
        }
    }

    /**
     * Sky over the sea: horizon, sun glitter, wave lines and sometimes a sailboat.
     *
     * @param list<Rgb> $palette
     */
    public static function water(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        [$p0, $p1, $p2] = $palette;
        $horizon = $height * $rng->between(0.36, 0.5);
        Draw::rows($raster, 0, $horizon, static fn(float $t): array => Color::mix(Color::lighter($p0, 0.25), Color::lighter($p1, 0.65), $t));
        Draw::rows($raster, $horizon, $height, static fn(float $t): array => Color::mix(Color::darker($p2, 0.1), Color::darker($p2, 0.55), $t));
        $sunX = $rng->between($width * 0.2, $width * 0.8);
        Draw::disc($raster, $sunX, $horizon - $rng->between(6, 24), $rng->between(14, 24), [255, 240, 190], 0.95);
        for ($line = 0; $line < 18; ++$line) {
            $y = $horizon + 4 + pow($line / 18, 1.5) * ($height - $horizon);
            $amp = 1 + ($y - $horizon) * 0.04;
            $freq = $rng->between(0.04, 0.09);
            $phase = $rng->between(0, 6.28);
            $previous = null;
            for ($x = 0; $x <= $width; $x += 6) {
                $point = new Point($x, $y + $amp * Fdlibm::sin($x * $freq + $phase));
                if ($previous !== null) {
                    Draw::line($raster, $previous, $point, 1.2, Color::WHITE, $rng->between(0.12, 0.3));
                }
                $previous = $point;
            }
        }
        for ($spark = 0; $spark < 24; ++$spark) {
            $y = $horizon + $rng->between(3, $height - $horizon);
            $x = $sunX + $rng->between(-1, 1) * (12 + ($y - $horizon) * 0.5);
            Draw::line($raster, new Point($x, $y), new Point($x + $rng->between(5, 14), $y), 1.4, [255, 244, 200], 0.6);
        }
        if ($rng->chance(0.6)) {
            $x = $rng->between(50, $width - 50);
            $y = $horizon + $rng->between(8, 30);
            Draw::polygons($raster, [Shared::poly([
                [$x - 16, $y],
                [$x + 16, $y],
                [$x + 10, $y + 7],
                [$x - 11, $y + 7],
            ])], [60, 40, 34]);
            Draw::polygons($raster, [Shared::poly([
                [$x - 1, $y - 1],
                [$x - 1, $y - 26],
                [$x + 14, $y - 1],
            ])], [245, 245, 240]);
            Draw::polygons($raster, [Shared::poly([
                [$x - 4, $y - 3],
                [$x - 4, $y - 20],
                [$x - 14, $y - 3],
            ])], [230, 230, 224]);
        }
    }

    /**
     * Deep space: nebula blobs, many stars of different brightness and a ringed planet.
     *
     * @param list<Rgb> $palette
     */
    public static function starfield(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $raster->linearGradient(
            Color::darker($rng->pick($palette), 0.85),
            Color::darker($rng->pick($palette), 0.7),
            $rng->between(0, 6.28),
        );
        // The nebula and star counts are re-drawn on every pass, as in the reference.
        for ($index = 0; $index < $rng->int(3, 6); ++$index) {
            Draw::polygons(
                $raster,
                [Shared::wobble($rng, $rng->between(0, $width), $rng->between(0, $height), $rng->between(40, 90))],
                Color::lighter($rng->pick($palette), 0.1),
                $rng->between(0.1, 0.25),
            );
        }
        $noise = $rng->pixelNoise();
        for ($star = 0; $star < $rng->int(110, 170); ++$star) {
            $x = $noise() * $width;
            $y = $noise() * $height;
            $level = 120 + $noise() * 135;
            Draw::rect($raster, $x, $y, 1.4, 1.4, [$level, $level, min(255, $level + 20)], 0.9);
        }
        for ($star = 0; $star < 9; ++$star) {
            $x = $noise() * $width;
            $y = $noise() * $height;
            $size = 2 + $noise() * 3;
            Draw::line($raster, new Point($x - $size, $y), new Point($x + $size, $y), 1, [255, 255, 235], 0.8);
            Draw::line($raster, new Point($x, $y - $size), new Point($x, $y + $size), 1, [255, 255, 235], 0.8);
        }
        $px = $rng->between(70, $width - 70);
        $py = $rng->between(50, $height - 50);
        $radius = $rng->between(24, 38);
        $body = Color::lighter($rng->pick($palette), 0.1);
        $frame = [
            'x0' => (int) floor($px - $radius - 2),
            'y0' => (int) floor($py - $radius - 2),
            'width' => (int) ceil($radius * 2 + 4),
            'height' => (int) ceil($radius * 2 + 4),
        ];
        $planet = Geometry::fillPolygons([Geometry::circlePoints($px, $py, $radius, 48)], $frame);
        $lit = Geometry::fillPolygons([Geometry::circlePoints($px - $radius * 0.35, $py - $radius * 0.35, $radius * 1.0, 48)], $frame);
        $raster->paint($planet, $body);
        $raster->paint($planet->subtract($lit), Color::darker($body, 0.6), 0.75);
        for ($band = 0; $band < 3; ++$band) {
            $by = $py + $rng->between(-0.6, 0.6) * $radius;
            $raster->paint(
                $planet->combine(
                    Geometry::fillPolygons([Shared::poly([
                        [$px - $radius, $by - 2],
                        [$px + $radius, $by - 2],
                        [$px + $radius, $by + 2],
                        [$px - $radius, $by + 2],
                    ])], $frame),
                    static fn(float $a, float $b): float => min($a, $b),
                ),
                Color::lighter($body, 0.35),
                0.35,
            );
        }
        $tilt = $rng->between(-0.4, 0.4);
        $ring = [];
        for ($index = 0; $index < 48; ++$index) {
            $a = ($index / 48) * M_PI * 2;
            $rx = Fdlibm::cos($a) * $radius * 1.7;
            $ry = Fdlibm::sin($a) * $radius * 0.35;
            $ring[] = new Point(
                $px + $rx * Fdlibm::cos($tilt) - $ry * Fdlibm::sin($tilt),
                $py + $rx * Fdlibm::sin($tilt) + $ry * Fdlibm::cos($tilt),
            );
        }
        $ringColor = Color::lighter($body, 0.5);
        $count = count($ring);
        for ($index = 0; $index < $count; ++$index) {
            Draw::line($raster, $ring[$index], $ring[($index + 1) % $count], 2, $ringColor, 0.8);
        }
    }

    /**
     * Layered alpine peaks with snow caps and a shimmering lake reflection below.
     *
     * @param list<Rgb> $palette
     */
    public static function mountains(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        [$p0, $p1, $p2, $p3] = $palette;
        $horizon = $height * $rng->between(0.58, 0.68);
        Draw::rows($raster, 0, $horizon, static fn(float $t): array => Color::mix(Color::lighter($p0, 0.22), Color::lighter($p1, 0.58), $t));
        Draw::disc(
            $raster,
            $rng->between($width * 0.2, $width * 0.8),
            $rng->between($height * 0.14, $horizon * 0.45),
            $rng->between(14, 22),
            [255, 240, 185],
            0.92,
        );
        // Two layers of jagged snow-capped peaks.
        for ($layer = 0; $layer < 2; ++$layer) {
            $peaks = $rng->int(3, 5);
            $bodyColor = Color::darker($layer === 0 ? $p2 : $p3, $layer === 0 ? 0.22 : 0.45);
            $snowColor = Color::mix(Color::WHITE, Color::lighter($p0, 0.7), 0.25);
            $baseY = $horizon + $layer * 10;
            for ($i = 0; $i < $peaks; ++$i) {
                $cx = (($i + 0.5) / $peaks) * $width + $rng->between(-24, 24);
                $span = $rng->between(54, 96);
                $peakH = $rng->between(48, 86) * ($layer === 0 ? 1 : 0.75);
                $tipY = max(12, $baseY - $peakH);
                Draw::polygons($raster, [Shared::poly([
                    [$cx - $span, $baseY],
                    [$cx, $tipY],
                    [$cx + $span, $baseY],
                ])], $bodyColor);
                // Snow cap on top third of the peak.
                $cap = 0.34;
                $capY = $tipY + ($baseY - $tipY) * $cap;
                Draw::polygons($raster, [Shared::poly([
                    [$cx - $span * $cap, $capY],
                    [$cx, $tipY],
                    [$cx + $span * $cap, $capY],
                    [$cx + $span * $cap * 0.35, $capY - 4],
                    [$cx - $span * $cap * 0.2, $capY + 5],
                ])], $snowColor, 0.92);
            }
        }
        // Alpine lake below the horizon with subtle horizontal shimmer.
        Draw::rows($raster, $horizon, $height, static fn(float $t): array => Color::mix(Color::darker($p1, 0.2), Color::darker($p3, 0.55), $t));
        for ($i = 0; $i < 16; ++$i) {
            $y = $horizon + 4 + $rng->between(0, $height - $horizon - 6);
            $x = $rng->between(0, $width - 30);
            Draw::line($raster, new Point($x, $y), new Point($x + $rng->between(18, 52), $y), 1.3, Color::WHITE, $rng->between(0.15, 0.35));
        }
    }

    /**
     * Polar twilight sky with glowing aurora ribbons, twinkling stars and snow-dusted pines.
     *
     * @param list<Rgb> $palette
     */
    public static function aurora(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $skyTop = Color::darker($palette[0], 0.65);
        $skyBottom = Color::darker($palette[1], 0.45);
        $horizon = $height * $rng->between(0.62, 0.72);
        Draw::rows($raster, 0, $horizon, static fn(float $t): array => Color::mix($skyTop, $skyBottom, $t));
        // Twinkling stars in upper sky.
        for ($i = 0; $i < 45; ++$i) {
            Draw::disc(
                $raster,
                $rng->between(4, $width - 4),
                $rng->between(4, $horizon - 10),
                $rng->between(0.7, 1.6),
                Color::WHITE,
                $rng->between(0.25, 0.75),
            );
        }
        // Flowing northern-lights curtain ribbons.
        $ribbonColors = [Color::lighter($palette[2], 0.25), Color::lighter($palette[3], 0.3)];
        for ($r = 0; $r < 2; ++$r) {
            $col = $ribbonColors[$r];
            $baseY = $horizon * $rng->between(0.25, 0.58);
            $freq = $rng->between(0.012, 0.022);
            $phase = $rng->between(0, M_PI * 2);
            $amp = $rng->between(14, 28);
            for ($x = 0; $x < $width; $x += 6) {
                $y = $baseY + $amp * Fdlibm::sin($x * $freq + $phase);
                $h = $rng->between(26, 48);
                Draw::line($raster, new Point($x, $y - $h * 0.5), new Point($x, $y + $h * 0.5), 7, $col, $rng->between(0.14, 0.3));
            }
        }
        // Dark ridge and snow reflection below.
        Shared::ridge($raster, $rng, $horizon, 14, Color::darker($palette[0], 0.72), 4);
        $ground = Color::mix(Color::darker($palette[1], 0.55), Color::WHITE, 0.2);
        Draw::rows($raster, $horizon + 12, $height, static fn(float $t): array => Color::mix($ground, Color::darker($ground, 0.35), $t));
        for ($i = 0; $i < 10; ++$i) {
            $tx = $rng->between(10, $width - 10);
            $ty = $horizon + $rng->between(4, 16);
            $th = $rng->between(18, 34);
            Draw::polygons($raster, [Shared::poly([
                [$tx - $th * 0.3, $ty],
                [$tx, $ty - $th],
                [$tx + $th * 0.3, $ty],
            ])], Color::darker($palette[0], 0.78));
        }
    }

    /**
     * Golden-hour sunset over layered island silhouettes and shimmering water.
     *
     * @param list<Rgb> $palette
     */
    public static function archipelago(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $horizon = $height * $rng->between(0.46, 0.56);
        $skyTop = $palette[0];
        $skyBottom = Color::lighter($palette[1], 0.32);
        Draw::rows($raster, 0, $horizon, static fn(float $t): array => Color::mix($skyTop, $skyBottom, $t));
        $sunX = $rng->between($width * 0.25, $width * 0.75);
        $sunY = $horizon - $rng->between(18, 42);
        $sunR = $rng->between(16, 26);
        Draw::disc($raster, $sunX, $sunY, $sunR * 1.9, Color::lighter($skyBottom, 0.25), 0.22);
        Draw::disc($raster, $sunX, $sunY, $sunR, [255, 244, 200], 0.92);
        // Distant and near island silhouettes.
        for ($layer = 0; $layer < 2; ++$layer) {
            $islandColor = Color::darker($palette[2 + $layer], 0.35 + $layer * 0.2);
            for ($i = 0; $i < 2; ++$i) {
                $cx = $rng->between($width * 0.12, $width * 0.88);
                $span = $rng->between(48, 95);
                $peak = $rng->between(22, 46) * ($layer === 0 ? 1 : 0.7);
                $points = [];
                for ($s = 0; $s <= 16; ++$s) {
                    $u = $s / 16;
                    $x = $cx - $span + $u * $span * 2;
                    $y = $horizon + 2 - $peak * pow(Fdlibm::sin($u * M_PI), 1.3);
                    $points[] = new Point($x, $y);
                }
                $points[] = new Point($cx + $span, $horizon + 4);
                $points[] = new Point($cx - $span, $horizon + 4);
                Draw::polygons($raster, [$points], $islandColor);
            }
        }
        // Shimmering ocean below horizon and sun reflection column.
        $seaTop = Color::mix($palette[2], $skyBottom, 0.35);
        $seaBottom = Color::darker($palette[2], 0.45);
        Draw::rows($raster, $horizon, $height, static fn(float $t): array => Color::mix($seaTop, $seaBottom, $t));
        for ($i = 0; $i < 16; ++$i) {
            $t = $i / 16;
            $y = $horizon + 4 + pow($t, 1.25) * ($height - $horizon - 8);
            $half = (1 - $t * 0.5) * $rng->between(14, 34);
            Draw::line($raster, new Point($sunX - $half, $y), new Point($sunX + $half, $y), 2.2, [255, 240, 195], 0.42);
        }
        for ($i = 0; $i < 18; ++$i) {
            $y = $rng->between($horizon + 6, $height - 4);
            $x = $rng->between(8, $width - 48);
            Draw::line($raster, new Point($x, $y), new Point($x + $rng->between(16, 44), $y), 1.2, Color::WHITE, 0.22);
        }
    }

    /**
     * Layered terracotta sandstone mesas and striated canyon cliffs with a winding floor.
     *
     * @param list<Rgb> $palette
     */
    public static function canyon(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $skyTop = Color::lighter($palette[0], 0.2);
        $skyBottom = Color::lighter($palette[1], 0.38);
        $horizon = $height * $rng->between(0.36, 0.46);
        Draw::rows($raster, 0, $horizon, static fn(float $t): array => Color::mix($skyTop, $skyBottom, $t));
        Shared::cloud($raster, $rng, $rng->between(40, $width - 40), $horizon * 0.35, 28, 0.35);
        // Three receding flat-topped mesas.
        for ($layer = 0; $layer < 3; ++$layer) {
            $yTop = $horizon + $layer * $height * 0.14;
            $col = Color::darker($palette[($layer + 1) % count($palette)], $layer * 0.16);
            $points = [new Point(0, $height)];
            $x = 0;
            while ($x <= $width + 20) {
                $plateauW = $rng->between(32, 74);
                $stepH = $rng->between(-18, 22);
                $points[] = new Point($x, $yTop + $stepH);
                $points[] = new Point($x + $plateauW, $yTop + $stepH);
                $x += $plateauW + $rng->between(12, 26);
            }
            $points[] = new Point($width + 20, $height);
            Draw::polygons($raster, [$points], $col);
            // Horizontal rock strata lines.
            for ($s = 0; $s < 3; ++$s) {
                $sy = $yTop + 14 + $s * 11;
                Draw::line($raster, new Point(0, $sy), new Point($width, $sy), 1.4, Color::lighter($col, 0.22), 0.26);
            }
        }
    }
}
