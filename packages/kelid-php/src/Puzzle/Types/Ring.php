<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Types;

use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\Color;
use TejaratShayan\Kelid\Puzzle\Draw;
use TejaratShayan\Kelid\Puzzle\Families;
use TejaratShayan\Kelid\Puzzle\Fdlibm;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Geometry;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Scene;
use TejaratShayan\Kelid\Puzzle\SceneFamily;

/**
 * Concentric Ring Alignment: one rich circular picture split into a fixed outer ring (`image`)
 * and a pre-rotated inner disc (`piece`). The user rotates the inner disc until the image seams
 * align seamlessly.
 */
final class Ring
{
    public const SIZE = 216;
    public const INNER_SIZE = 124;
    /** Accepted deviation in degrees; see {@see Rotate::TOLERANCE} for why it stays above 7.5. */
    public const TOLERANCE = 8;

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        $size = self::SIZE;
        $innerSize = self::INNER_SIZE;
        $cx = $size / 2;
        $cy = $size / 2;
        $innerR = $innerSize / 2 - 2;

        // Paint a continuous structured scene on a square canvas.
        $base = new Raster($size, $size);
        Scene::paintBackground($base, $rng, [
            ...Families::structured(),
            SceneFamily::PersianTile,
            SceneFamily::StainedGlass,
            SceneFamily::Waves,
        ]);
        // Add a subtle diagonal landmark line across the seam so alignment is unmistakable.
        $lineAngle = $rng->between(0, M_PI);
        $dx = Fdlibm::cos($lineAngle) * $size * 0.48;
        $dy = Fdlibm::sin($lineAngle) * $size * 0.48;
        Draw::line($base, new Point($cx - $dx, $cy - $dy), new Point($cx + $dx, $cy + $dy), 2.2, Color::WHITE, 0.32);

        // Pick a random initial rotation well away from upright (0 degrees).
        $shownAngle = $rng->int(42, 318);
        $rad = ($shownAngle * M_PI) / 180;
        $cos = Fdlibm::cos(-$rad);
        $sin = Fdlibm::sin(-$rad);

        // Extract the inner circular disc, pre-rotated by `shownAngle`, into a transparent RGBA sprite.
        $piece = new Raster($innerSize, $innerSize);
        $half = $innerSize / 2;
        $mask = Geometry::fillPolygons([Geometry::circlePoints($half, $half, $innerR)], [
            'x0' => 0,
            'y0' => 0,
            'width' => $innerSize,
            'height' => $innerSize,
        ]);

        for ($y = 0; $y < $innerSize; ++$y) {
            for ($x = 0; $x < $innerSize; ++$x) {
                $alpha = $mask->at($x, $y);
                if ($alpha === 0.0) {
                    continue;
                }
                $rx = $x - $half;
                $ry = $y - $half;
                $sx = $cx + $rx * $cos - $ry * $sin;
                $sy = $cy + $rx * $sin + $ry * $cos;
                [$r, $g, $b] = $base->sample($sx, $sy);
                $at = ($y * $innerSize + $x) * 4;
                $piece->data[$at] = Num::byte($r);
                $piece->data[$at + 1] = Num::byte($g);
                $piece->data[$at + 2] = Num::byte($b);
                $piece->data[$at + 3] = Num::byte(Num::round($alpha * 255));
            }
        }

        // Soft dark recessed socket in the centre of the outer ring so the seam pops cleanly.
        Draw::disc($base, $cx, $cy, $innerR + 1.5, [18, 22, 32], 0.35);
        $base->addGrain($rng->pixelNoise(), $rng->range($rng->style->grain));
        Png::snapToPalette($base, true, $rng->style->ditherPhase);

        return new GeneratedPuzzle(
            type: PuzzleType::Ring,
            image: Png::encodeIndexed($base),
            width: $size,
            height: $size,
            answer: ['kind' => 'ring', 'shownAngle' => $shownAngle, 'tolerance' => self::TOLERANCE],
            piece: Png::encodeRgba($piece),
            pieceWidth: $innerSize,
            pieceHeight: $innerSize,
        );
    }
}
