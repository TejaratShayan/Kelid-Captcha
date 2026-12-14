<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Types;

use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Glyph;
use TejaratShayan\Kelid\Puzzle\Icon;
use TejaratShayan\Kelid\Puzzle\IconKind;
use TejaratShayan\Kelid\Puzzle\Layout;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Scene;
use TejaratShayan\Kelid\Puzzle\Style;

/**
 * Odd-One-Out: 7 to 10 colourful shapes scattered on a rich background; all share the same shape
 * except ONE distinct odd shape. The user taps the odd shape once.
 */
final class Odd
{
    public const WIDTH = 360;
    public const HEIGHT = 220;
    public const TOLERANCE = 26;

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        $width = self::WIDTH;
        $height = self::HEIGHT;
        $raster = new Raster($width, $height);
        Scene::paintBackground($raster, $rng);

        $glyphs = $rng->shuffle(Style::allowedGlyphs($rng->style, IconKind::cases()));
        $majorityKind = $glyphs[0];
        $oddKind = $glyphs[1];

        $count = $rng->int(7, 10);
        $spots = Layout::scatter(
            $rng,
            $count,
            ['left' => 34, 'right' => $width - 34, 'top' => 34, 'bottom' => $height - 34],
            64,
        );

        $oddIdx = $rng->int(0, count($spots) - 1);
        $baseHue = $rng->between(0, 360);
        $oddSpot = $spots[$oddIdx];

        foreach ($spots as $index => $spot) {
            $kind = $index === $oddIdx ? $oddKind : $majorityKind;
            $hue = Num::mod($baseHue + $index * (360 / count($spots)) + $rng->between(-12, 12), 360);
            $color = Glyph::iconColor($rng, $hue);
            $radius = $rng->between(17, 21);
            $angle = $rng->between(-0.45, 0.45);
            Glyph::drawIcon($raster, new Icon($kind, $color), $spot->x, $spot->y, $radius, $angle, false, $rng->style);
        }

        $raster->addGrain($rng->pixelNoise(), $rng->range($rng->style->grain));
        Png::snapToPalette($raster, true, $rng->style->ditherPhase);

        return new GeneratedPuzzle(
            type: PuzzleType::Odd,
            image: Png::encodeIndexed($raster),
            width: $width,
            height: $height,
            answer: [
                'kind' => 'odd',
                'target' => ['x' => Num::round($oddSpot->x), 'y' => Num::round($oddSpot->y)],
                'tolerance' => self::TOLERANCE,
            ],
            count: 1,
        );
    }
}
