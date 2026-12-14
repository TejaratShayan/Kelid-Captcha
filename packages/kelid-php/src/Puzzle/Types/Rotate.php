<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Types;

use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\Color;
use TejaratShayan\Kelid\Puzzle\Draw;
use TejaratShayan\Kelid\Puzzle\Fdlibm;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Geometry;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\RotateScenes;

/**
 * Rotate: a small landscape (sky, hills, ground, trees, houses) is shown turned by a random angle;
 * the user turns it back upright. The scene is drawn larger and turned by sampling, so no corner or
 * edge tells the angle; the client clips the square to a circle.
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 * @phpstan-type Palette array{sky: array{Rgb, Rgb}, ground: array{Rgb, Rgb}, hills: array{Rgb, Rgb}, foliage: Rgb, stars: bool}
 */
final class Rotate
{
    public const SIZE = 192;
    /**
     * Accepted deviation from upright, in degrees. A blind guess lands in the window with odds of
     * 2 x tolerance / 360. It cannot shrink below 7.5: the 15-degree buttons of the widget would
     * then miss an answer that falls between two steps.
     */
    public const TOLERANCE = 8;
    /** The unrotated scene is larger than the picture so its corners stay filled at any angle. */
    private const SOURCE = 280;

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        $scene = self::paintScene($rng);
        // Never close to upright: at least 42 deg away so the puzzle is never "already solved" and
        // even 15-degree button/keyboard steps need at least 3 inputs (matching minKeySamples).
        $shown = $rng->int(42, 318);
        $radians = ($shown * M_PI) / 180;
        $cos = Fdlibm::cos($radians);
        $sin = Fdlibm::sin($radians);
        $image = new Raster(self::SIZE, self::SIZE);
        $centre = self::SIZE / 2;
        $source = self::SOURCE / 2;
        $data = $scene->data;
        $out = $image->data;
        for ($y = 0; $y < self::SIZE; ++$y) {
            for ($x = 0; $x < self::SIZE; ++$x) {
                $dx = $x + 0.5 - $centre;
                $dy = $y + 0.5 - $centre;
                // Inverse of the clockwise (screen) rotation by `shown`.
                $sx = $source + $dx * $cos + $dy * $sin;
                $sy = $source - $dx * $sin + $dy * $cos;
                $x0 = min(self::SOURCE - 2, max(0, (int) floor($sx)));
                $y0 = min(self::SOURCE - 2, max(0, (int) floor($sy)));
                $tx = min(1, max(0, $sx - $x0));
                $ty = min(1, max(0, $sy - $y0));
                $a = ($y0 * self::SOURCE + $x0) * 4;
                $b = $a + 4;
                $c = $a + self::SOURCE * 4;
                $d = $c + 4;
                $at = ($y * self::SIZE + $x) * 4;
                for ($k = 0; $k < 3; ++$k) {
                    $out[$at + $k] = Num::byte(
                        $data[$a + $k] * (1 - $tx) * (1 - $ty)
                        + $data[$b + $k] * $tx * (1 - $ty)
                        + $data[$c + $k] * (1 - $tx) * $ty
                        + $data[$d + $k] * $tx * $ty,
                    );
                }
                $out[$at + 3] = 255;
            }
        }
        $image->data = $out;
        $image->addGrain($rng->pixelNoise(), $rng->range($rng->style->grain) * 0.75);
        Png::snapToPalette($image, true, $rng->style->ditherPhase);

        return new GeneratedPuzzle(
            type: PuzzleType::Rotate,
            image: Png::encodeIndexed($image),
            width: self::SIZE,
            height: self::SIZE,
            answer: ['kind' => 'rotate', 'shownAngle' => $shown, 'tolerance' => self::TOLERANCE],
        );
    }

    /**
     * Palettes where the sky is NOT always the brighter half (night over snow), so "light on top"
     * does not give the orientation away; the upright trees and houses do.
     *
     * @return Palette
     */
    private static function randomPalette(Rng $rng): array
    {
        $hue = $rng->between(0, 360);
        switch ($rng->int(0, 3)) {
            case 0:
                return [
                    'sky' => [Color::hsl(205, 0.7, 0.62), Color::hsl(200, 0.6, 0.86)],
                    'ground' => [Color::hsl(110 + $rng->between(-20, 20), 0.45, 0.34), Color::hsl(95, 0.5, 0.26)],
                    'hills' => [Color::hsl(130, 0.35, 0.42), Color::hsl(150, 0.3, 0.32)],
                    'foliage' => Color::hsl(140, 0.55, 0.2),
                    'stars' => false,
                ];
            case 1:
                return [
                    'sky' => [Color::hsl(250 + $rng->between(-20, 20), 0.5, 0.28), Color::hsl(20, 0.85, 0.62)],
                    'ground' => [Color::hsl(30, 0.35, 0.22), Color::hsl(20, 0.3, 0.16)],
                    'hills' => [Color::hsl(270, 0.3, 0.26), Color::hsl(260, 0.3, 0.2)],
                    'foliage' => Color::hsl(280, 0.3, 0.1),
                    'stars' => false,
                ];
            case 2:
                return [
                    'sky' => [Color::hsl(225, 0.6, 0.12), Color::hsl(215, 0.5, 0.26)],
                    'ground' => [Color::hsl(200, 0.2, 0.92), Color::hsl(210, 0.25, 0.8)],
                    'hills' => [Color::hsl(210, 0.2, 0.74), Color::hsl(215, 0.25, 0.64)],
                    'foliage' => Color::hsl(215, 0.4, 0.22),
                    'stars' => true,
                ];
            default:
                return [
                    'sky' => [Color::hsl($hue, 0.45, 0.8), Color::hsl($hue + 25, 0.5, 0.9)],
                    'ground' => [Color::hsl($hue + 160, 0.4, 0.4), Color::hsl($hue + 170, 0.45, 0.3)],
                    'hills' => [Color::hsl($hue + 120, 0.35, 0.5), Color::hsl($hue + 140, 0.35, 0.4)],
                    'foliage' => Color::hsl($hue + 150, 0.5, 0.18),
                    'stars' => false,
                ];
        }
    }

    /**
     * An axis-aligned box as a polygon (anti-aliased, unlike `Draw::rect`).
     *
     * @param Rgb $color
     */
    private static function box(
        Raster $scene,
        float|int $left,
        float|int $top,
        float|int $right,
        float|int $bottom,
        array $color,
    ): void {
        Draw::polygons($scene, [[
            new Point($left, $top),
            new Point($right, $top),
            new Point($right, $bottom),
            new Point($left, $bottom),
        ]], $color);
    }

    /**
     * @param Palette $palette
     */
    private static function paintTree(Raster $scene, float $x, float $base, float $height, array $palette): void
    {
        $width = $height * 0.4;
        $trunk = $height * 0.2;
        self::box($scene, $x - 2.5, $base - $trunk, $x + 2.5, $base, [70, 45, 30]);
        for ($tier = 0; $tier < 3; ++$tier) {
            $bottom = $base - $trunk - $tier * $height * 0.22;
            $top = $bottom - $height * 0.45;
            $half = $width * (1 - $tier * 0.22);
            Draw::polygons(
                $scene,
                [[new Point($x - $half, $bottom), new Point($x + $half, $bottom), new Point($x, $top)]],
                Color::mix($palette['foliage'], [255, 255, 255], $tier * 0.08),
            );
        }
    }

    private static function paintHouse(Raster $scene, float $x, float $base, float $size, Rng $rng): void
    {
        $wall = Color::hsl($rng->between(0, 60), 0.5, $rng->between(0.55, 0.8));
        $roof = Color::hsl($rng->between(0, 25), 0.6, 0.35);
        self::box($scene, $x - $size / 2, $base - $size * 0.7, $x + $size / 2, $base, $wall);
        Draw::polygons($scene, [[
            new Point($x - $size * 0.62, $base - $size * 0.7),
            new Point($x + $size * 0.62, $base - $size * 0.7),
            new Point($x, $base - $size * 1.2),
        ]], $roof);
        self::box($scene, $x - $size * 0.1, $base - $size * 0.35, $x + $size * 0.1, $base, [60, 40, 30]);
    }

    /** The upright scene: sky above, hills, ground below, trees and houses standing on it. */
    private static function paintScene(Rng $rng): Raster
    {
        // Half of the puzzles show the countryside below; the rest one of the other upright scenes.
        if ($rng->chance(0.5)) {
            $other = new Raster(self::SOURCE, self::SOURCE);
            $painter = $rng->pick(RotateScenes::all());
            $painter($other, $rng);

            return $other;
        }

        return self::paintCountryside($rng);
    }

    private static function paintCountryside(Rng $rng): Raster
    {
        $palette = self::randomPalette($rng);
        $scene = new Raster(self::SOURCE, self::SOURCE);
        $horizon = self::SOURCE * $rng->between(0.5, 0.6);
        $scene->linearGradient($palette['sky'][0], $palette['sky'][1], M_PI / 2);
        if ($palette['stars']) {
            $noise = $rng->pixelNoise();
            for ($index = 0; $index < 60; ++$index) {
                $sx = $noise() * self::SOURCE;
                $sy = $noise() * $horizon;
                Draw::polygons($scene, [Geometry::circlePoints($sx, $sy, 0.6 + $noise() * 0.9, 8)], [255, 255, 230], 0.9);
            }
        }
        // Sun or moon in the upper half.
        Draw::polygons(
            $scene,
            [Geometry::circlePoints(
                $rng->between(60, self::SOURCE - 60),
                $rng->between(30, $horizon * 0.55),
                $rng->between(12, 22),
            )],
            $palette['stars'] ? [240, 240, 225] : [255, 235, 160],
            0.95,
        );
        for ($layer = 0; $layer < 2; ++$layer) {
            $amplitude = $rng->between(10, 26);
            $frequency = $rng->between(0.012, 0.03);
            $phase = $rng->between(0, M_PI * 2);
            $points = [];
            for ($x = 0; $x <= self::SOURCE; $x += 6) {
                $points[] = new Point($x, $horizon - 8 - $layer * 12 + $amplitude * Fdlibm::sin($x * $frequency + $phase));
            }
            $points[] = new Point(self::SOURCE, self::SOURCE);
            $points[] = new Point(0, self::SOURCE);
            Draw::polygons($scene, [$points], $palette['hills'][$layer]);
        }
        for ($y = (int) ceil($horizon); $y < self::SOURCE; ++$y) {
            $color = Color::mix($palette['ground'][0], $palette['ground'][1], ($y - $horizon) / (self::SOURCE - $horizon));
            $r = Num::byte($color[0]);
            $g = Num::byte($color[1]);
            $b = Num::byte($color[2]);
            for ($x = 0; $x < self::SOURCE; ++$x) {
                $at = ($y * self::SOURCE + $x) * 4;
                $scene->data[$at] = $r;
                $scene->data[$at + 1] = $g;
                $scene->data[$at + 2] = $b;
            }
        }
        $things = $rng->int(3, 5);
        for ($index = 0; $index < $things; ++$index) {
            $x = $rng->between(self::SOURCE * 0.22, self::SOURCE * 0.78);
            $base = $rng->between($horizon + 18, $horizon + 70);
            if ($rng->chance(0.3)) {
                self::paintHouse($scene, $x, $base, $rng->between(26, 38), $rng);
            } else {
                self::paintTree($scene, $x, $base, $rng->between(34, 60), $palette);
            }
        }
        $scene->addClouds($rng, 12, 16);

        return $scene;
    }
}
