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
use TejaratShayan\Kelid\Puzzle\Shapes;
use TejaratShayan\Kelid\Puzzle\Style;

/**
 * Shadow: a dark silhouette in the top part and eight coloured objects below it. One object has
 * exactly the silhouette's shape and pose; the others are the same glyph turned by a quarter,
 * half or three quarters, its mirror image (when the glyph is handed) and different glyphs. The
 * user drags the right object onto the silhouette (or taps the object, then the silhouette). The
 * silhouette is larger than the objects, and colour plays no part. The answer is the object's
 * centre (grab) and the silhouette's centre (drop).
 *
 * @phpstan-type Candidate array{kind: IconKind, angle: float|int, mirror: bool, truth: bool}
 */
final class Shadow
{
    public const WIDTH = 360;
    public const HEIGHT = 250;
    /** Accepted distance of the grab point from the right object's centre. */
    public const FROM_TOLERANCE = 19;
    /** Accepted distance of the drop point from the shadow's centre (the shadow is larger). */
    public const TO_TOLERANCE = 26;
    /** Candidates: blind odds after perfect segmentation are 1 in 8. */
    public const CANDIDATES = 8;

    private const SHADOW_RADIUS = 31;
    private const OBJECT_RADIUS = 18;

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        $image = new Raster(self::WIDTH, self::HEIGHT);
        Scene::paintBackground($image, $rng);

        $kind = $rng->pick(Style::allowedGlyphs($rng->style, Shapes::orientedKinds()));
        $handed = in_array($kind, Shapes::handedKinds(), true);
        $pose = $rng->between(-0.35, 0.35);
        /** @var list<Candidate> $candidates */
        $candidates = [['kind' => $kind, 'angle' => $pose, 'mirror' => false, 'truth' => true]];
        $turns = $rng->shuffle([M_PI / 2, M_PI, -M_PI / 2]);
        foreach (array_slice($turns, 0, $handed ? 2 : 3) as $turn) {
            $candidates[] = ['kind' => $kind, 'angle' => $pose + $turn, 'mirror' => false, 'truth' => false];
        }
        if ($handed) {
            $candidates[] = ['kind' => $kind, 'angle' => $pose, 'mirror' => true, 'truth' => false];
        }
        $others = array_slice(
            $rng->shuffle(array_values(array_filter(
                Style::allowedGlyphs($rng->style, Shapes::orientedKinds()),
                static fn(IconKind $candidate): bool => $candidate !== $kind,
            ))),
            0,
            max(0, self::CANDIDATES - count($candidates)),
        );
        foreach ($others as $other) {
            $candidates[] = ['kind' => $other, 'angle' => $rng->between(-0.35, 0.35), 'mirror' => false, 'truth' => false];
        }
        $order = $rng->shuffle($candidates);

        // The silhouette panel: a calm lighter area with the dark shape in it.
        $panelBottom = 104;
        $panel = Color::hsl($rng->between(0, 360), 0.2, 0.9);
        Draw::polygons($image, [[
            new Point(10, 10),
            new Point(self::WIDTH - 10, 10),
            new Point(self::WIDTH - 10, $panelBottom),
            new Point(10, $panelBottom),
        ]], $panel, 0.8);
        $shadowX = $rng->between(90, self::WIDTH - 90);
        $shadowY = $rng->between(48, $panelBottom - 34);
        $frame = [
            'x0' => (int) floor($shadowX - self::SHADOW_RADIUS - 4),
            'y0' => (int) floor($shadowY - self::SHADOW_RADIUS - 4),
            'width' => (int) ceil(self::SHADOW_RADIUS * 2 + 8),
            'height' => (int) ceil(self::SHADOW_RADIUS * 2 + 8),
        ];
        $silhouette = Shapes::iconMask($kind, $shadowX, $shadowY, self::SHADOW_RADIUS, $pose, $frame);
        $image->paint($silhouette->blurred(2)->shifted(2, 3), [0, 0, 0], 0.25);
        $image->paint($silhouette, [34, 38, 56], 0.94);

        // Objects in two rows of four, jittered; lines behind them break up clean segmentation.
        for ($index = 0; $index < 4; ++$index) {
            Draw::line(
                $image,
                new Point($rng->between(0, self::WIDTH), $rng->between($panelBottom, self::HEIGHT)),
                new Point($rng->between(0, self::WIDTH), $rng->between($panelBottom, self::HEIGHT)),
                $rng->between(1.5, 3),
                Color::hsl($rng->between(0, 360), 0.6, 0.5),
                0.45,
            );
        }
        $from = ['x' => 0, 'y' => 0];
        foreach ($order as $index => $candidate) {
            $column = $index % 4;
            $row = intdiv($index, 4);
            $x = 48 + $column * 88 + $rng->between(-14, 14);
            $y = $panelBottom + 40 + $row * 62 + $rng->between(-6, 6);
            Glyph::drawIcon(
                $image,
                new Icon($candidate['kind'], Glyph::iconColor($rng, $rng->between(0, 360))),
                $x,
                $y,
                self::OBJECT_RADIUS + $rng->between(-1, 1),
                $candidate['angle'],
                $candidate['mirror'],
                $rng->style,
            );
            if ($candidate['truth']) {
                $from = ['x' => Num::round($x), 'y' => Num::round($y)];
            }
        }
        Png::snapToPalette($image, true, $rng->style->ditherPhase);

        return new GeneratedPuzzle(
            type: PuzzleType::Shadow,
            image: Png::encodeIndexed($image),
            width: self::WIDTH,
            height: self::HEIGHT,
            answer: [
                'kind' => 'shadow',
                'from' => $from,
                'to' => ['x' => Num::round($shadowX), 'y' => Num::round($shadowY)],
                'fromTolerance' => self::FROM_TOLERANCE,
                'toTolerance' => self::TO_TOLERANCE,
            ],
            count: 2,
        );
    }
}
