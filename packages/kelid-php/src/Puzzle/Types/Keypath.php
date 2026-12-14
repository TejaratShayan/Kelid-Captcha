<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Types;

use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\Color;
use TejaratShayan\Kelid\Puzzle\Draw;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Glyph;
use TejaratShayan\Kelid\Puzzle\Icon;
use TejaratShayan\Kelid\Puzzle\IconKind;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Scene;

/**
 * Key-to-Lock Path (signature Kelid puzzle): 3 distinct curved paths connect 3 left starting
 * nodes to 3 right lock targets. One left node holds the golden Key (`from`); the user drags or
 * taps from the Key to the connected target (`to`) at the other end of its path.
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 */
final class Keypath
{
    public const WIDTH = 360;
    public const HEIGHT = 220;
    public const TOLERANCE = 30;

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        $width = self::WIDTH;
        $height = self::HEIGHT;
        $raster = new Raster($width, $height);
        Scene::paintBackground($raster, $rng);
        // Subtle veil so the curved paths stand out cleanly over any scene family.
        $total = count($raster->data);
        for ($i = 0; $i < $total; $i += 4) {
            $raster->data[$i] = Num::byte($raster->data[$i] * 0.72 + 24);
            $raster->data[$i + 1] = Num::byte($raster->data[$i + 1] * 0.72 + 28);
            $raster->data[$i + 2] = Num::byte($raster->data[$i + 2] * 0.72 + 36);
        }

        $leftX = 44 + Num::round($rng->between(-6, 6));
        $rightX = $width - 44 + Num::round($rng->between(-6, 6));
        $lanes = [];
        foreach ([44, 110, 176] as $laneY) {
            $lanes[] = $laneY + Num::round($rng->between(-12, 12));
        }
        $perm = $rng->shuffle([0, 1, 2]);
        $keyLane = $rng->int(0, 2);
        $targetLane = $perm[$keyLane];

        $baseHue = $rng->between(0, 360);
        // All paths share one colour and are stacked in random order: neither a colour match between
        // the two ends nor "the path on top at a crossing is the key's" gives the answer away. A person
        // follows the smooth curves; a bot has to trace them.
        $pathColor = Glyph::iconColor($rng, $baseHue);
        $drawOrder = $rng->shuffle([0, 1, 2]);

        foreach ($drawOrder as $i) {
            $start = new Point($leftX, $lanes[$i]);
            $end = new Point($rightX, $lanes[$perm[$i]]);
            $mid1Y = $rng->between(30, $height - 30);
            $mid2Y = $rng->between(30, $height - 30);
            $c1 = new Point($width * $rng->between(0.32, 0.44), $mid1Y);
            $c2 = new Point($width * $rng->between(0.56, 0.68), $mid2Y);
            self::drawTube($raster, $start, $c1, $c2, $end, $pathColor);
        }

        // Draw left starting medallions (decoy dots + golden Key on `keyLane`).
        for ($i = 0; $i < 3; ++$i) {
            $y = $lanes[$i];
            if ($i === $keyLane) {
                Draw::disc($raster, $leftX, $y, 22, [255, 220, 90], 0.96);
                Draw::disc($raster, $leftX, $y, 18, [40, 32, 16], 0.85);
                Glyph::drawIcon($raster, new Icon(IconKind::Key, [255, 206, 56]), $leftX, $y, 15, -0.35, false, $rng->style);
            } else {
                Draw::disc($raster, $leftX, $y, 14, Color::WHITE, 0.92);
                Draw::disc($raster, $leftX, $y, 9, Color::darker([120, 130, 150], 0.35), 0.95);
            }
        }

        // Draw right target lock/shield medallions.
        for ($i = 0; $i < 3; ++$i) {
            $y = $lanes[$i];
            Draw::disc($raster, $rightX, $y, 21, Color::WHITE, 0.95);
            Draw::disc($raster, $rightX, $y, 17, [30, 38, 56], 0.92);
            Glyph::drawIcon(
                $raster,
                new Icon(IconKind::Shield, Glyph::iconColor($rng, Num::mod($baseHue + 40 + $i * 90, 360))),
                $rightX,
                $y,
                13,
                0,
                false,
                $rng->style,
            );
        }

        $raster->addGrain($rng->pixelNoise(), $rng->between(3, 6));
        Png::snapToPalette($raster, true, $rng->style->ditherPhase);

        return new GeneratedPuzzle(
            type: PuzzleType::Keypath,
            image: Png::encodeIndexed($raster),
            width: $width,
            height: $height,
            answer: [
                'kind' => 'keypath',
                'from' => ['x' => $leftX, 'y' => $lanes[$keyLane]],
                'to' => ['x' => $rightX, 'y' => $lanes[$targetLane]],
                'fromTolerance' => self::TOLERANCE,
                'toTolerance' => self::TOLERANCE,
            ],
            count: 2,
        );
    }

    private static function cubicPoint(Point $p0, Point $p1, Point $p2, Point $p3, float $t): Point
    {
        $u = 1 - $t;

        return new Point(
            $u ** 3 * $p0->x + 3 * $u ** 2 * $t * $p1->x + 3 * $u * $t ** 2 * $p2->x + $t ** 3 * $p3->x,
            $u ** 3 * $p0->y + 3 * $u ** 2 * $t * $p1->y + 3 * $u * $t ** 2 * $p2->y + $t ** 3 * $p3->y,
        );
    }

    /**
     * @param Rgb $color
     */
    private static function drawTube(Raster $raster, Point $p0, Point $p1, Point $p2, Point $p3, array $color): void
    {
        $steps = 28;
        $pts = [];
        for ($i = 0; $i <= $steps; ++$i) {
            $pts[] = self::cubicPoint($p0, $p1, $p2, $p3, $i / $steps);
        }
        $outline = [22, 26, 36];
        for ($i = 1; $i < count($pts); ++$i) {
            Draw::line($raster, $pts[$i - 1], $pts[$i], 8.5, $outline, 0.82);
        }
        for ($i = 1; $i < count($pts); ++$i) {
            Draw::line($raster, $pts[$i - 1], $pts[$i], 4.8, $color, 0.96);
        }
    }
}
