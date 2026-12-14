<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use Closure;

/**
 * Upright scenes for the rotate puzzle. Each one has clear orientation cues that a person reads at
 * once (sky above, ground below, things standing on the ground) without a "brighter on top"
 * shortcut: the palette is random and the sky is sometimes the darker half.
 *
 * The order of every random draw is part of the seeded behaviour (parity with the Node server),
 * including the loops whose bound is drawn again on every iteration.
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 */
final class RotateScenes
{
    private function __construct() {}

    /**
     * The eight scenes, in the order of the reference list.
     *
     * @return list<Closure(Raster, Rng): void>
     */
    public static function all(): array
    {
        return [
            self::seaside(...),
            self::desert(...),
            self::town(...),
            self::alpine(...),
            self::hotAirBalloons(...),
            self::windmill(...),
            self::bridge(...),
            self::sakura(...),
        ];
    }

    /** Sea, sand, a lighthouse or a palm and a sailboat. */
    public static function seaside(Raster $scene, Rng $rng): void
    {
        $width = $scene->width;
        $height = $scene->height;
        $hue = $rng->between(180, 230);
        [$top, $bottom] = self::skyColors($rng, $hue);
        $horizon = $height * $rng->between(0.42, 0.52);
        Draw::rows($scene, 0, $horizon, static fn(float $t): array => Color::mix($top, $bottom, $t));
        $sea = Color::hsl($hue + 5, 0.55, $rng->between(0.28, 0.42));
        Draw::rows($scene, $horizon, $height, static fn(float $t): array => Color::mix($sea, Color::darker($sea, 0.45), $t));
        Draw::disc(
            $scene,
            $rng->between(50, $width - 50),
            $horizon - $rng->between(20, 70),
            $rng->between(14, 24),
            [255, 238, 180],
            0.95,
        );
        for ($line = 0; $line < 14; ++$line) {
            $y = $horizon + 6 + ($line / 14) ** 1.4 * ($height * 0.4);
            $phase = $rng->between(0, 6.28);
            $previous = null;
            for ($x = 0; $x <= $width; $x += 8) {
                $point = new Point($x, $y + 2 * Fdlibm::sin($x * 0.07 + $phase));
                if ($previous !== null) {
                    Draw::line($scene, $previous, $point, 1.3, Color::WHITE, $rng->between(0.12, 0.3));
                }
                $previous = $point;
            }
        }
        // The beach: a wavy edge, sand below it.
        $edge = $height * 0.8;
        $shore = [];
        for ($x = 0; $x <= $width; $x += 8) {
            $shore[] = new Point($x, $edge + 7 * Fdlibm::sin($x * 0.03 + $rng->between(0, 1)));
        }
        $shore[] = new Point($width, $height);
        $shore[] = new Point(0, $height);
        Draw::polygons($scene, [$shore], Color::hsl(40, 0.55, $rng->between(0.6, 0.75)));
        $x = $rng->between($width * 0.2, $width * 0.8);
        if ($rng->chance(0.5)) {
            // Lighthouse: striped tapered tower, gallery, lamp, roof.
            $base = $edge + 4;
            $tower = $rng->between(100, 130);
            $half = static fn(float|int $t): float|int => 14 - $t * 5;
            for ($stripe = 0; $stripe < 4; ++$stripe) {
                $y1 = $base - ($stripe / 4) * $tower;
                $y0 = $base - (($stripe + 1) / 4) * $tower;
                Draw::polygons(
                    $scene,
                    [[
                        new Point($x - $half($stripe / 4), $y1),
                        new Point($x + $half($stripe / 4), $y1),
                        new Point($x + $half(($stripe + 1) / 4), $y0),
                        new Point($x - $half(($stripe + 1) / 4), $y0),
                    ]],
                    $stripe % 2 === 0 ? [236, 236, 232] : [200, 50, 46],
                );
            }
            Draw::rect($scene, $x - 12, $base - $tower - 5, 24, 5, [50, 50, 56]);
            Draw::rect($scene, $x - 7, $base - $tower - 16, 14, 11, [255, 224, 120]);
            Draw::polygons(
                $scene,
                [[
                    new Point($x - 11, $base - $tower - 16),
                    new Point($x + 11, $base - $tower - 16),
                    new Point($x, $base - $tower - 30),
                ]],
                [60, 50, 60],
            );
        } else {
            // Palm: a leaning trunk and fronds spreading up and out.
            $base = $edge + 10;
            $lean = $rng->between(-18, 18);
            $topX = $x + $lean;
            $topY = $base - $rng->between(90, 120);
            Draw::polygons(
                $scene,
                [[
                    new Point($x - 4, $base),
                    new Point($x + 4, $base),
                    new Point($topX + 2, $topY),
                    new Point($topX - 2, $topY),
                ]],
                [110, 78, 48],
            );
            for ($frond = 0; $frond < 6; ++$frond) {
                $angle = -M_PI + ($frond / 5) * M_PI;
                $tipX = $topX + Fdlibm::cos($angle) * 44;
                $tipY = $topY + Fdlibm::sin($angle) * 22 + 14;
                Draw::polygons(
                    $scene,
                    [[
                        new Point($topX, $topY),
                        new Point(($topX + $tipX) / 2, ($topY + $tipY) / 2 - 12),
                        new Point($tipX, $tipY),
                        new Point(($topX + $tipX) / 2, ($topY + $tipY) / 2 + 3),
                    ]],
                    [34, 120, 70],
                );
            }
        }
        // Sailboat on the water.
        $bx = $rng->between(30, $width - 40);
        $by = $horizon + $rng->between(14, 40);
        Draw::polygons(
            $scene,
            [[
                new Point($bx - 16, $by),
                new Point($bx + 16, $by),
                new Point($bx + 10, $by + 7),
                new Point($bx - 11, $by + 7),
            ]],
            [70, 46, 40],
        );
        Draw::polygons(
            $scene,
            [[new Point($bx, $by - 1), new Point($bx, $by - 26), new Point($bx + 15, $by - 1)]],
            [248, 248, 244],
        );
        $scene->addClouds($rng, 12, 18);
    }

    /** Dunes, a big sun, cacti and far mesas. */
    public static function desert(Raster $scene, Rng $rng): void
    {
        $width = $scene->width;
        $height = $scene->height;
        $hue = $rng->between(15, 45);
        [$top, $bottom] = self::skyColors($rng, $hue + 160);
        $horizon = $height * $rng->between(0.5, 0.58);
        Draw::rows($scene, 0, $height, static fn(float $t): array => Color::mix($top, $bottom, min(1, $t * 1.4)));
        Draw::disc(
            $scene,
            $rng->between(60, $width - 60),
            $rng->between(40, $horizon - 30),
            $rng->between(22, 34),
            [255, 232, 160],
            0.95,
        );
        // Mesas on the horizon.
        $mesa = Color::mix(Color::hsl($hue, 0.45, 0.5), $bottom, 0.45);
        // The bound is drawn again on every iteration, like the reference loop.
        for ($index = 0; $index < $rng->int(2, 3); ++$index) {
            $x = $rng->between(20, $width - 80);
            $w = $rng->between(50, 90);
            $h = $rng->between(26, 48);
            Draw::polygons(
                $scene,
                [[
                    new Point($x, $horizon + 2),
                    new Point($x + 10, $horizon - $h),
                    new Point($x + $w - 10, $horizon - $h),
                    new Point($x + $w, $horizon + 2),
                ]],
                $mesa,
            );
        }
        for ($layer = 0; $layer < 3; ++$layer) {
            $base = $horizon + $layer * ($height - $horizon) * 0.28;
            $phase = $rng->between(0, 6.28);
            $points = [];
            for ($x = 0; $x <= $width; $x += 6) {
                $points[] = new Point($x, $base + 14 * Fdlibm::sin($x * 0.012 + $phase) + 6 * Fdlibm::sin($x * 0.04 + $phase * 2));
            }
            $points[] = new Point($width, $height);
            $points[] = new Point(0, $height);
            Draw::polygons($scene, [$points], Color::darker(Color::hsl($hue, 0.6, $rng->between(0.55, 0.7)), $layer * 0.12));
        }
        for ($index = 0; $index < $rng->int(2, 4); ++$index) {
            $x = $rng->between(30, $width - 30);
            $base = $rng->between($horizon + 40, $height - 20);
            $size = $rng->between(34, 60);
            $green = Color::darker([60, 140, 82], $rng->between(0, 0.25));
            Draw::rect($scene, $x - 5, $base - $size, 10, $size, $green);
            Draw::polygons(
                $scene,
                [[
                    new Point($x - 5, $base - $size),
                    new Point($x + 5, $base - $size),
                    new Point($x, $base - $size - 6),
                ]],
                $green,
            );
            foreach ([-1, 1] as $side) {
                $arm = $rng->between(0.35, 0.6) * $size;
                Draw::rect($scene, $x + $side * 5 - ($side < 0 ? 12 : 0), $base - $arm, 12, 6, $green);
                Draw::rect($scene, $x + $side * 15 - ($side < 0 ? 6 : 0), $base - $arm - 16, 6, 22, $green);
            }
        }
        $scene->addClouds($rng, 12, 18);
    }

    /** A street of houses with windows and doors, a road and street lamps. */
    public static function town(Raster $scene, Rng $rng): void
    {
        $width = $scene->width;
        $height = $scene->height;
        [$top, $bottom] = self::skyColors($rng, $rng->between(0, 360));
        $ground = $height * 0.74;
        Draw::rows($scene, 0, $ground, static fn(float $t): array => Color::mix($top, $bottom, $t));
        Draw::disc(
            $scene,
            $rng->between(40, $width - 40),
            $rng->between(24, 80),
            $rng->between(12, 20),
            [250, 240, 200],
            0.9,
        );
        Draw::rows($scene, $ground, $height, static fn(float $t): array => Color::mix([74, 76, 84], [52, 54, 62], $t));
        // Pavement and road markings.
        Draw::rect($scene, 0, $ground, $width, 10, [150, 150, 156]);
        for ($x = 6; $x < $width; $x += 44) {
            Draw::rect($scene, $x, $ground + 34, 24, 4, [236, 220, 120]);
        }
        $x = $rng->between(-12, 4);
        while ($x < $width) {
            $w = $rng->between(40, 64);
            $h = $rng->between(50, 100);
            $wall = Color::hsl($rng->between(0, 60), $rng->between(0.3, 0.6), $rng->between(0.5, 0.78));
            Draw::rect($scene, $x, $ground - $h, $w, $h, $wall);
            $roof = Color::hsl($rng->between(0, 25), 0.55, 0.32);
            if ($rng->chance(0.6)) {
                Draw::polygons(
                    $scene,
                    [[
                        new Point($x - 4, $ground - $h),
                        new Point($x + $w + 4, $ground - $h),
                        new Point($x + $w / 2, $ground - $h - $rng->between(16, 30)),
                    ]],
                    $roof,
                );
            } else {
                Draw::rect($scene, $x - 3, $ground - $h - 6, $w + 6, 6, $roof);
            }
            for ($wy = $ground - $h + 10; $wy < $ground - 34; $wy += 22) {
                for ($wx = $x + 7; $wx < $x + $w - 14; $wx += 18) {
                    Draw::rect($scene, $wx, $wy, 10, 13, Color::lighter(Color::hsl(205, 0.5, 0.6), $rng->between(0, 0.3)));
                    Draw::rect($scene, $wx, $wy + 13, 10, 2, Color::darker($wall, 0.35));
                }
            }
            Draw::rect($scene, $x + $w / 2 - 5, $ground - 26, 10, 26, Color::hsl($rng->between(0, 40), 0.4, 0.25));
            $x += $w + $rng->between(0, 6);
        }
        for ($index = 0; $index < 2; ++$index) {
            $lx = $rng->between(30, $width - 30);
            Draw::rect($scene, $lx - 1.5, $ground - 56, 3, 60, [40, 40, 46]);
            Draw::disc($scene, $lx, $ground - 58, 5, [255, 240, 170], 0.95);
        }
        $scene->addClouds($rng, 10, 18);
    }

    /** Snow-capped alpine peaks over a lake, a pine shore and birds in the sky. */
    public static function alpine(Raster $scene, Rng $rng): void
    {
        $width = $scene->width;
        $height = $scene->height;
        $hue = $rng->between(190, 235);
        [$top, $bottom] = self::skyColors($rng, $hue);
        $horizon = $height * $rng->between(0.56, 0.64);
        Draw::rows($scene, 0, $horizon, static fn(float $t): array => Color::mix($top, $bottom, $t));
        Draw::disc(
            $scene,
            $rng->between(50, $width - 50),
            $rng->between(32, $horizon * 0.48),
            $rng->between(14, 22),
            [255, 240, 180],
            0.95,
        );
        // Snow-capped peaks standing upright on the horizon.
        $peakColor = Color::hsl($hue + 10, 0.28, 0.34);
        for ($i = 0; $i < 3; ++$i) {
            $cx = $width * (0.2 + $i * 0.3) + $rng->between(-18, 18);
            $span = $rng->between(65, 92);
            $tipY = $horizon - $rng->between(68, 106);
            Draw::polygons(
                $scene,
                [[
                    new Point($cx - $span, $horizon + 2),
                    new Point($cx, $tipY),
                    new Point($cx + $span, $horizon + 2),
                ]],
                Color::darker($peakColor, $i * 0.08),
            );
            $capY = $tipY + ($horizon - $tipY) * 0.36;
            Draw::polygons(
                $scene,
                [[
                    new Point($cx - $span * 0.36, $capY),
                    new Point($cx, $tipY),
                    new Point($cx + $span * 0.36, $capY),
                ]],
                [244, 248, 252],
            );
        }
        // Lake below the mountains.
        $waterColor = Color::hsl($hue, 0.5, 0.34);
        Draw::rows($scene, $horizon, $height, static fn(float $t): array => Color::mix($waterColor, Color::darker($waterColor, 0.45), $t));
        for ($i = 0; $i < 12; ++$i) {
            $y = $horizon + 6 + $rng->between(0, $height - $horizon - 12);
            $x = $rng->between(10, $width - 50);
            Draw::line($scene, new Point($x, $y), new Point($x + $rng->between(20, 46), $y), 1.4, Color::WHITE, 0.25);
        }
        // Foreground shore and upright pines.
        $shoreY = $height * 0.82;
        Draw::rect($scene, 0, $shoreY, $width, $height - $shoreY, Color::hsl(115, 0.4, 0.24));
        for ($i = 0; $i < 4; ++$i) {
            $tx = $rng->between(34, $width - 34);
            $base = $rng->between($shoreY + 8, $height - 10);
            $h = $rng->between(32, 48);
            Draw::rect($scene, $tx - 2.5, $base - $h * 0.25, 5, $h * 0.25, [76, 52, 34]);
            Draw::polygons(
                $scene,
                [[
                    new Point($tx - $h * 0.32, $base - $h * 0.2),
                    new Point($tx + $h * 0.32, $base - $h * 0.2),
                    new Point($tx, $base - $h),
                ]],
                [28, 92, 54],
            );
        }
        $scene->addClouds($rng, 10, 18);
    }

    /** Rolling green hills below a cloudy sky with upright colorful hot-air balloons. */
    public static function hotAirBalloons(Raster $scene, Rng $rng): void
    {
        $width = $scene->width;
        $height = $scene->height;
        $hue = $rng->between(190, 235);
        [$top, $bottom] = self::skyColors($rng, $hue);
        $horizon = $height * $rng->between(0.62, 0.7);
        Draw::rows($scene, 0, $horizon + 12, static fn(float $t): array => Color::mix($top, $bottom, $t));
        // Soft rolling hills at the bottom.
        for ($layer = 0; $layer < 2; ++$layer) {
            $hillCol = Color::hsl($rng->between(95, 138), 0.45, 0.34 - $layer * 0.09);
            $pts = [];
            $phase = $rng->between(0, 6.28);
            for ($x = 0; $x <= $width; $x += 8) {
                $pts[] = new Point($x, $horizon + $layer * 22 + 12 * Fdlibm::sin($x * 0.022 + $phase));
            }
            $pts[] = new Point($width, $height);
            $pts[] = new Point(0, $height);
            Draw::polygons($scene, [$pts], $hillCol);
        }
        // 2-3 upright hot-air balloons with hanging baskets.
        $count = $rng->int(2, 3);
        for ($i = 0; $i < $count; ++$i) {
            $cx = $width * (0.24 + ($i * 0.52) / max(1, $count - 1)) + $rng->between(-14, 14);
            $cy = $rng->between($height * 0.24, $height * 0.44);
            $r = $rng->between(20, 30);
            $mainCol = Color::hsl($rng->between(0, 360), 0.72, 0.52);
            $stripeCol = Color::lighter($mainCol, 0.38);
            // Hanging basket + ropes.
            $basketY = $cy + $r * 1.45;
            Draw::line($scene, new Point($cx - $r * 0.32, $cy + $r * 0.85), new Point($cx - 5, $basketY), 1.3, [70, 52, 36], 0.9);
            Draw::line($scene, new Point($cx + $r * 0.32, $cy + $r * 0.85), new Point($cx + 5, $basketY), 1.3, [70, 52, 36], 0.9);
            Draw::rect($scene, $cx - 7, $basketY, 14, 10, [132, 86, 46]);
            // Balloon envelope + center vertical stripe.
            Draw::disc($scene, $cx, $cy, $r, $mainCol, 1);
            Draw::polygons(
                $scene,
                [[
                    new Point($cx - $r * 0.48, $cy + $r * 0.72),
                    new Point($cx + $r * 0.48, $cy + $r * 0.72),
                    new Point($cx + $r * 0.3, $cy + $r * 1.02),
                    new Point($cx - $r * 0.3, $cy + $r * 1.02),
                ]],
                Color::darker($mainCol, 0.15),
            );
            Draw::polygons(
                $scene,
                [[
                    new Point($cx, $cy - $r),
                    new Point($cx + $r * 0.34, $cy),
                    new Point($cx, $cy + $r),
                    new Point($cx - $r * 0.34, $cy),
                ]],
                $stripeCol,
            );
        }
        $scene->addClouds($rng, 8, 16);
    }

    /** Golden meadow with an upright windmill and four lattice sails on a gentle hill. */
    public static function windmill(Raster $scene, Rng $rng): void
    {
        $width = $scene->width;
        $height = $scene->height;
        $hue = $rng->between(195, 240);
        [$top, $bottom] = self::skyColors($rng, $hue);
        $horizon = $height * $rng->between(0.58, 0.66);
        Draw::rows($scene, 0, $horizon, static fn(float $t): array => Color::mix($top, $bottom, $t));
        Draw::disc(
            $scene,
            $rng->between(48, $width - 48),
            $rng->between(32, $horizon * 0.5),
            18,
            [255, 240, 175],
            0.95,
        );
        // Golden-green field below horizon.
        $fieldTop = Color::hsl($rng->between(65, 95), 0.5, 0.42);
        $fieldBot = Color::hsl($rng->between(50, 80), 0.45, 0.28);
        Draw::rows($scene, $horizon, $height, static fn(float $t): array => Color::mix($fieldTop, $fieldBot, $t));
        // Windmill tower standing upright.
        $mx = $width * $rng->between(0.42, 0.58);
        $base = $height * 0.84;
        $towerH = $rng->between(92, 112);
        Draw::polygons(
            $scene,
            [[
                new Point($mx - 24, $base),
                new Point($mx + 24, $base),
                new Point($mx + 14, $base - $towerH),
                new Point($mx - 14, $base - $towerH),
            ]],
            [224, 214, 198],
        );
        // Conical roof + wooden door.
        Draw::polygons(
            $scene,
            [[
                new Point($mx - 18, $base - $towerH),
                new Point($mx + 18, $base - $towerH),
                new Point($mx, $base - $towerH - 22),
            ]],
            [138, 62, 48],
        );
        Draw::rect($scene, $mx - 7, $base - 22, 14, 22, [88, 56, 36]);
        // Four angled windmill sails.
        $hubY = $base - $towerH + 6;
        $sailLen = 58;
        $startAngle = $rng->between(0.3, 0.9);
        for ($i = 0; $i < 4; ++$i) {
            $a = $startAngle + ($i * M_PI) / 2;
            $ex = $mx + Fdlibm::cos($a) * $sailLen;
            $ey = $hubY + Fdlibm::sin($a) * $sailLen;
            $px = -Fdlibm::sin($a) * 10;
            $py = Fdlibm::cos($a) * 10;
            Draw::polygons(
                $scene,
                [[
                    new Point($mx + Fdlibm::cos($a) * 14, $hubY + Fdlibm::sin($a) * 14),
                    new Point($ex, $ey),
                    new Point($ex + $px, $ey + $py),
                    new Point($mx + Fdlibm::cos($a) * 14 + $px, $hubY + Fdlibm::sin($a) * 14 + $py),
                ]],
                [240, 232, 212],
            );
            Draw::line($scene, new Point($mx, $hubY), new Point($ex, $ey), 3, [76, 52, 34], 1);
        }
        Draw::disc($scene, $mx, $hubY, 5, [60, 44, 30], 1);
        $scene->addClouds($rng, 10, 18);
    }

    /** Arched suspension bridge with upright towers spanning across a shimmering river. */
    public static function bridge(Raster $scene, Rng $rng): void
    {
        $width = $scene->width;
        $height = $scene->height;
        $hue = $rng->between(195, 250);
        [$top, $bottom] = self::skyColors($rng, $hue);
        $waterY = $height * $rng->between(0.62, 0.7);
        Draw::rows($scene, 0, $waterY, static fn(float $t): array => Color::mix($top, $bottom, $t));
        $waterCol = Color::hsl($hue + 5, 0.5, 0.28);
        Draw::rows($scene, $waterY, $height, static fn(float $t): array => Color::mix($waterCol, Color::darker($waterCol, 0.45), $t));
        for ($i = 0; $i < 14; ++$i) {
            $y = $rng->between($waterY + 6, $height - 6);
            $x = $rng->between(10, $width - 50);
            Draw::line($scene, new Point($x, $y), new Point($x + $rng->between(20, 48), $y), 1.4, Color::WHITE, 0.24);
        }
        // Bridge deck and twin upright towers.
        $deckY = $waterY - 22;
        $steel = $rng->chance(0.5) ? [196, 62, 48] : [64, 78, 96];
        $t1 = $width * 0.28;
        $t2 = $width * 0.72;
        $towerTop = $deckY - $rng->between(68, 86);
        // Suspension cables curving down from tower tops.
        $drawCable = static function (float|int $x0, float|int $y0, float|int $x1, float|int $y1, float|int $sag) use ($scene, $steel): void {
            $prev = null;
            for ($s = 0; $s <= 14; ++$s) {
                $u = $s / 14;
                $p = new Point($x0 + ($x1 - $x0) * $u, $y0 + ($y1 - $y0) * $u + $sag * 4 * $u * (1 - $u));
                if ($prev !== null) {
                    Draw::line($scene, $prev, $p, 2.2, $steel, 0.95);
                }
                $prev = $p;
            }
        };
        $drawCable(0, $deckY, $t1, $towerTop, 12);
        $drawCable($t1, $towerTop, $t2, $towerTop, $deckY - $towerTop - 10);
        $drawCable($t2, $towerTop, $width, $deckY, 12);
        // Vertical suspenders.
        for ($x = $t1 + 14; $x < $t2; $x += 14) {
            $u = ($x - $t1) / ($t2 - $t1);
            $cy = $towerTop + ($deckY - $towerTop - 10) * 4 * $u * (1 - $u);
            Draw::line($scene, new Point($x, $cy), new Point($x, $deckY), 1.2, Color::lighter($steel, 0.2), 0.75);
        }
        // Twin towers + cross-braces + road deck.
        foreach ([$t1, $t2] as $tx) {
            Draw::rect($scene, $tx - 6, $towerTop, 12, $waterY - $towerTop + 8, $steel);
            Draw::rect($scene, $tx - 10, $towerTop + 14, 20, 5, Color::darker($steel, 0.15));
            Draw::rect($scene, $tx - 10, $towerTop + 34, 20, 5, Color::darker($steel, 0.15));
        }
        Draw::rect($scene, 0, $deckY, $width, 8, Color::darker($steel, 0.22));
        $scene->addClouds($rng, 8, 16);
    }

    /** Spring sky, grassy hill, upright vermilion torii gate, and pink cherry-blossom canopy. */
    public static function sakura(Raster $scene, Rng $rng): void
    {
        $width = $scene->width;
        $height = $scene->height;
        $hue = $rng->between(200, 240);
        [$top, $bottom] = self::skyColors($rng, $hue);
        $horizon = $height * $rng->between(0.62, 0.7);
        Draw::rows($scene, 0, $horizon, static fn(float $t): array => Color::mix($top, $bottom, $t));
        // Grassy hill below.
        $hillPts = [];
        for ($x = 0; $x <= $width; $x += 8) {
            $hillPts[] = new Point($x, $horizon + 10 * Fdlibm::sin($x * 0.018));
        }
        $hillPts[] = new Point($width, $height);
        $hillPts[] = new Point(0, $height);
        Draw::polygons($scene, [$hillPts], Color::hsl(112, 0.42, 0.3));
        // Upright vermilion torii gate centered on the hill.
        $gx = $width * $rng->between(0.45, 0.56);
        $base = $height * 0.82;
        $gateH = $rng->between(74, 92);
        $vermilion = [204, 48, 42];
        Draw::rect($scene, $gx - 26, $base - $gateH, 8, $gateH, $vermilion);
        Draw::rect($scene, $gx + 18, $base - $gateH, 8, $gateH, $vermilion);
        Draw::rect($scene, $gx - 34, $base - $gateH + 14, 68, 7, $vermilion);
        Draw::polygons(
            $scene,
            [[
                new Point($gx - 42, $base - $gateH - 6),
                new Point($gx + 42, $base - $gateH - 6),
                new Point($gx + 36, $base - $gateH + 4),
                new Point($gx - 36, $base - $gateH + 4),
            ]],
            [42, 36, 40],
        );
        // Cherry blossom tree trunk + pink canopy on one side.
        $tx = $gx < $width * 0.5 ? $width * 0.8 : $width * 0.2;
        Draw::rect($scene, $tx - 5, $base - 64, 10, 64, [82, 54, 42]);
        for ($i = 0; $i < 9; ++$i) {
            Draw::disc(
                $scene,
                $tx + $rng->between(-32, 32),
                $base - 74 + $rng->between(-24, 14),
                $rng->between(14, 24),
                $i % 2 === 0 ? [248, 178, 202] : [255, 212, 226],
                0.92,
            );
        }
        $scene->addClouds($rng, 8, 16);
    }

    /**
     * Sky gradient colours (top, bottom): sometimes the dark half.
     *
     * @return array{Rgb, Rgb}
     */
    private static function skyColors(Rng $rng, float|int $hue): array
    {
        return $rng->chance(0.3)
            ? [Color::hsl($hue, 0.5, 0.16), Color::hsl($hue + 30, 0.55, 0.42)]
            : [Color::hsl($hue, 0.55, 0.62), Color::hsl($hue + 20, 0.6, 0.88)];
    }
}
