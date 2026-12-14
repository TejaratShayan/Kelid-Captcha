<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Types;

use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Glyph;
use TejaratShayan\Kelid\Puzzle\Icon;
use TejaratShayan\Kelid\Puzzle\IconKind;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Scene;
use TejaratShayan\Kelid\Puzzle\Shapes;
use TejaratShayan\Kelid\Puzzle\Style;

/**
 * Scale Match: draws a bold dark target silhouette at the centre of the scene at `targetScale *
 * baseRadius`, and returns a transparent coloured `piece` sprite drawn at `baseRadius`. The user
 * scales the piece (slider or keyboard) until it fits the silhouette.
 */
final class Scale
{
    public const WIDTH = 360;
    public const HEIGHT = 220;
    public const PIECE_SIZE = 128;
    public const BASE_RADIUS = 40;
    /**
     * Accepted distance in scale (2.4 px of radius). The answer is one number, so a blind guess hits
     * with odds of about 2 x tolerance / range; going lower than this asks a person for sub-pixel work.
     */
    public const TOLERANCE = 0.06;

    /** The widget's slider range; targets spread over all of it (minus a band around the start 1.0). */
    private const TARGET_MIN = 0.5;
    private const TARGET_MAX = 1.55;
    /** No target closer than this to the starting scale of 1.0 (it would be solved already). */
    private const START_BAND = 0.15;

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        $width = self::WIDTH;
        $height = self::HEIGHT;
        $cx = $width / 2;
        $cy = $height / 2;

        $raster = new Raster($width, $height);
        Scene::paintBackground($raster, $rng);

        $kind = $rng->pick(Style::allowedGlyphs($rng->style, IconKind::cases()));
        $angle = $rng->between(-0.25, 0.25);
        // Uniform over the whole slider range outside the band around the start, so no fixed guess is
        // favoured (a narrow target range let one constant answer win almost every other puzzle).
        $below = 1 - self::START_BAND - self::TARGET_MIN;
        $above = self::TARGET_MAX - (1 + self::START_BAND);
        $pick = $rng->between(0, $below + $above);
        $targetScale = $pick < $below
            ? self::TARGET_MIN + $pick
            : 1 + self::START_BAND + ($pick - $below);
        $targetRadius = self::BASE_RADIUS * $targetScale;

        // Draw crisp high-contrast target silhouette + bright outer rim at centre.
        $frame = [
            'x0' => (int) floor($cx - $targetRadius - 6),
            'y0' => (int) floor($cy - $targetRadius - 6),
            'width' => (int) ceil($targetRadius * 2 + 12),
            'height' => (int) ceil($targetRadius * 2 + 12),
        ];
        $targetMask = Shapes::iconMask($kind, $cx, $cy, $targetRadius, $angle, $frame);
        $rim = $targetMask
            ->blurred(2)
            ->combine($targetMask, static fn(float $blur, float $base): float => min(1.0, $blur * 3) * (1 - $base));
        $raster->paint($rim, [255, 255, 255], 0.92);
        $raster->paint($targetMask, [14, 18, 28], 0.78);

        $raster->addGrain($rng->pixelNoise(), $rng->range($rng->style->grain));
        Png::snapToPalette($raster, true, $rng->style->ditherPhase);

        // Draw the coloured resizable piece sprite at `BASE_RADIUS` on a transparent 128x128 canvas.
        $piece = new Raster(self::PIECE_SIZE, self::PIECE_SIZE);
        $color = Glyph::iconColor($rng, $rng->between(0, 360));
        Glyph::drawIcon(
            $piece,
            new Icon($kind, $color),
            self::PIECE_SIZE / 2,
            self::PIECE_SIZE / 2,
            self::BASE_RADIUS,
            $angle,
            false,
            $rng->style,
        );

        return new GeneratedPuzzle(
            type: PuzzleType::Scale,
            image: Png::encodeIndexed($raster),
            width: $width,
            height: $height,
            answer: [
                'kind' => 'scale',
                // JavaScript `Number(x.toFixed(3))`.
                'targetScale' => (float) sprintf('%.3f', $targetScale),
                'tolerance' => self::TOLERANCE,
            ],
            piece: Png::encodeRgba($piece),
            pieceWidth: self::PIECE_SIZE,
            pieceHeight: self::PIECE_SIZE,
        );
    }
}
