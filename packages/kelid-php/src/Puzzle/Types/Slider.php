<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Types;

use RuntimeException;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\Fdlibm;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Geometry;
use TejaratShayan\Kelid\Puzzle\Mask;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\PieceKind;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Scene;
use TejaratShayan\Kelid\Puzzle\Shapes;

/**
 * Slider jigsaw with several holes: a textured picture with 3-4 hole-shaped dents of which only
 * one matches the piece exactly; the others are turned, mirrored, resized or re-tabbed variants
 * with the same shading, so the user has to compare shapes. The piece is a separate transparent
 * sprite that the user drags freely in 2D from a tray under the picture. The answer is the sprite
 * position (top-left, image pixels) at which it sits in the true hole.
 *
 * The picture is quantised to the palette BEFORE the piece is cut out, and the piece shows
 * texture taken from a shifted place, so comparing its pixels with the (darkened) content of the
 * holes does not reveal the true one.
 *
 * @phpstan-type Box array{x: int, y: int, width: int, height: int}
 * @phpstan-type Hole array{mask: Mask, box: Box}
 * @phpstan-type Spot array{x: int, y: int}
 */
final class Slider
{
    public const WIDTH = 360;
    public const HEIGHT = 200;
    /** Accepted distance between the dropped piece and the true hole (image pixels, Euclidean). */
    public const TOLERANCE = 6;
    /** Distance of the piece's start corner from the picture's left edge and from its bottom edge. */
    public const START_MARGIN = 6;
    /** Empty room below the picture for the piece at rest: the piece sprite height plus this. */
    public const TRAY_PADDING = 12;

    /** Fewest and most holes (the true one included). */
    private const MIN_HOLES = 3;
    private const MAX_HOLES = 4;
    /** A decoy must overlap the true shape (same position) by less than this. */
    private const MAX_DECOY_OVERLAP = 0.86;
    /** Free space between two holes' bounding boxes and at the picture's edge. */
    private const HOLE_GAP = 8;
    private const EDGE_GAP = 4;

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        $scene = new Raster(self::WIDTH, self::HEIGHT);
        Scene::paintBackground($scene, $rng);
        Png::snapToPalette($scene, true, $rng->style->ditherPhase);

        $size = $rng->int(36, 44);
        $kind = $rng->chance(0.5) ? PieceKind::Jigsaw : $rng->pick(PieceKind::cases());
        $frame = (int) ceil($size * 1.8);
        $local = ['x0' => 0, 'y0' => 0, 'width' => $frame, 'height' => $frame];
        $truth = Shapes::pieceMask($kind, $frame / 2, $frame / 2, $size, $local, $rng)->crisp();

        // Decoy shapes are drawn once and re-used across layout attempts (drawing is the costly part).
        $pool = [];
        for ($tries = 0; count($pool) < self::MAX_HOLES - 1 && $tries < 12; ++$tries) {
            $decoy = self::decoyOf($truth, $kind, $size, $frame, $rng);
            if ($decoy !== null) {
                $pool[] = self::holeOf($decoy);
            }
        }
        if (count($pool) < self::MIN_HOLES - 1) {
            throw new RuntimeException('slider decoys could not be drawn');
        }

        $holes = [];
        $spots = null;
        for ($layout = 0; $layout < 40 && $spots === null; ++$layout) {
            $wanted = $layout < 25
                ? $rng->int(self::MIN_HOLES, min(self::MAX_HOLES, count($pool) + 1))
                : self::MIN_HOLES;
            $holes = [self::holeOf($truth), ...array_slice($rng->shuffle($pool), 0, $wanted - 1)];
            $spots = self::place($holes, $rng);
        }
        if ($spots === null) {
            throw new RuntimeException('slider layout did not fit');
        }

        $trueSpot = $spots[0];

        // The piece: pixels of a shifted place (see above), a soft shadow and a light rim, on a
        // transparent frame x frame sprite.
        $angle = $rng->between(0, M_PI * 2);
        $shift = $rng->between(14, 24);
        $dx = Num::round(Fdlibm::cos($angle) * $shift);
        $dy = Num::round(Fdlibm::sin($angle) * $shift);
        $piece = new Raster($frame, $frame);
        $piece->paint($truth->blurred(2)->shifted(1, 2), [0, 0, 0], 0.4);
        $piece->paint(
            $truth,
            static fn(int $x, int $y): array => $scene->pixel($trueSpot['x'] + $x + $dx, $trueSpot['y'] + $y + $dy),
        );
        $rim = $truth->combine(
            $truth->blurred(2),
            static fn(float $a, float $b): float => max(0.0, $a * (1 - $b) * 2.2),
        );
        $piece->paint($rim, [255, 255, 255], 0.55);

        // Every hole, the true one too, gets a strength from the same range.
        foreach ($holes as $index => $hole) {
            $spot = $spots[$index];
            self::shadeHole($scene, self::at($hole['mask'], $spot['x'], $spot['y']), $rng->between(0.85, 1));
        }
        // A faint round dent that looks like a hole too (never the right shape).
        $ringX = $rng->between(20, self::WIDTH - 20);
        $ringY = $rng->between(20, self::HEIGHT - 20);
        $ring = Geometry::fillPolygons([Geometry::circlePoints($ringX, $ringY, $rng->between(8, 12))], [
            'x0' => (int) floor($ringX - 14),
            'y0' => (int) floor($ringY - 14),
            'width' => 28,
            'height' => 28,
        ]);
        $scene->shade($ring, 0.8);

        Png::snapToPalette($scene, true, $rng->style->ditherPhase);

        return new GeneratedPuzzle(
            type: PuzzleType::Slider,
            image: Png::encodeIndexed($scene),
            width: self::WIDTH,
            height: self::HEIGHT,
            answer: [
                'kind' => 'slider',
                'x' => $trueSpot['x'],
                'y' => $trueSpot['y'],
                'size' => $frame,
                'start' => ['x' => self::START_MARGIN, 'y' => self::HEIGHT + self::START_MARGIN],
                'tolerance' => self::TOLERANCE,
            ],
            piece: Png::encodeRgba($piece),
            pieceWidth: $frame,
            pieceHeight: $frame,
            decoys: array_slice($spots, 1),
        );
    }

    /** Moves a mask of a local frame to absolute coordinates. */
    private static function at(Mask $mask, int $x0, int $y0): Mask
    {
        return new Mask($x0, $y0, $mask->width, $mask->height, $mask->data);
    }

    /** The hole look: darkened inside, inner shadow top-left, highlight bottom-right. */
    private static function shadeHole(Raster $scene, Mask $hole, float|int $strength): void
    {
        $lowered = $hole->shifted(2, 2);
        $inner = $hole->combine($lowered, static fn(float $a, float $b): float => max(0.0, $a - $b));
        $outer = $lowered->combine($hole, static fn(float $a, float $b): float => max(0.0, $a - $b));
        $scene->shade($hole, 1 - 0.5 * $strength);
        $scene->shade($inner, 1 - 0.35 * $strength);
        $scene->paint($outer, [255, 255, 255], 0.4 * $strength);
    }

    /**
     * @return Hole
     */
    private static function holeOf(Mask $mask): array
    {
        return [
            'mask' => $mask,
            'box' => $mask->bounds() ?? ['x' => 0, 'y' => 0, 'width' => $mask->width, 'height' => $mask->height],
        ];
    }

    /**
     * A decoy: the true shape changed in one subtle way (turned, mirrored, resized, other tabs or
     * sides) until it differs from the true one enough to tell apart when looking, but not by
     * darkness, edge strength or size class. Every hole is shaded and sharpened the same way.
     */
    private static function decoyOf(Mask $truth, PieceKind $kind, int $size, int $frame, Rng $rng): ?Mask
    {
        $local = ['x0' => 0, 'y0' => 0, 'width' => $frame, 'height' => $frame];
        for ($attempt = 0; $attempt < 10; ++$attempt) {
            $variant = $rng->int(0, 4);
            if ($variant === 0) {
                // Same family, other tabs / sides / points.
                $candidate = Shapes::pieceMask($kind, $frame / 2, $frame / 2, $size, $local, $rng)->crisp();
            } elseif ($variant === 1) {
                $candidate = $truth->transformed($rng->pick([M_PI / 2, M_PI, -M_PI / 2]), 1);
            } elseif ($variant === 2) {
                $candidate = $truth->transformed(0, 1, true);
            } elseif ($variant === 3) {
                $candidate = $truth->transformed(
                    $rng->between(-0.7, 0.7),
                    1 + ($rng->pick([0.8, 0.86, 1.16, 1.22]) - 1) * $rng->style->decoyVariation,
                );
            } else {
                $others = array_values(array_filter(
                    PieceKind::cases(),
                    static fn(PieceKind $candidateKind): bool => $candidateKind !== $kind,
                ));
                $other = $rng->pick($others);
                $candidate = Shapes::pieceMask(
                    $other,
                    $frame / 2,
                    $frame / 2,
                    $size * $rng->between(0.94, 1.06),
                    $local,
                    $rng,
                );
                $candidate = $candidate->crisp();
            }
            $bounds = $candidate->bounds();
            if ($bounds === null || $bounds['width'] < $size * 0.6) {
                continue;
            }
            if ($candidate->overlap($truth) < self::MAX_DECOY_OVERLAP) {
                return $candidate;
            }
        }

        return null;
    }

    /**
     * Random frame positions so that no two holes' boxes touch; null when it does not fit.
     *
     * @param list<Hole> $holes
     *
     * @return list<Spot>|null
     */
    private static function place(array $holes, Rng $rng): ?array
    {
        $placed = [];
        $boxes = [];
        foreach ($holes as $hole) {
            $found = false;
            for ($attempt = 0; $attempt < 80 && !$found; ++$attempt) {
                $box = $hole['box'];
                $minX = self::EDGE_GAP - $box['x'];
                $maxX = self::WIDTH - self::EDGE_GAP - $box['width'] - $box['x'];
                $minY = self::EDGE_GAP - $box['y'];
                $maxY = self::HEIGHT - self::EDGE_GAP - $box['height'] - $box['y'];
                if ($maxX < $minX || $maxY < $minY) {
                    return null;
                }
                $x = $rng->int($minX, $maxX);
                $y = $rng->int($minY, $maxY);
                $area = [
                    'left' => $x + $box['x'],
                    'top' => $y + $box['y'],
                    'right' => $x + $box['x'] + $box['width'],
                    'bottom' => $y + $box['y'] + $box['height'],
                ];
                $clear = true;
                foreach ($boxes as $other) {
                    if (!(
                        $area['left'] >= $other['right'] + self::HOLE_GAP
                        || $area['right'] <= $other['left'] - self::HOLE_GAP
                        || $area['top'] >= $other['bottom'] + self::HOLE_GAP
                        || $area['bottom'] <= $other['top'] - self::HOLE_GAP
                    )) {
                        $clear = false;
                        break;
                    }
                }
                if (!$clear) {
                    continue;
                }
                $boxes[] = $area;
                $placed[] = ['x' => $x, 'y' => $y];
                $found = true;
            }
            if (!$found) {
                return null;
            }
        }

        return $placed;
    }
}
