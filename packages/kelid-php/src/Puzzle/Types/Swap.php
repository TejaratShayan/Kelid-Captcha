<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Types;

use RuntimeException;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\Families;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Scene;

/**
 * Swap: a structured picture (landscape, skyline, sea, fabric, ...) is cut into 5 x 3 tiles by a
 * thin grid and two tiles trade places; the user taps (or drags from one to the other) the two
 * tiles that do not belong. Pairs whose swap leaves no visible break at the tile borders are
 * never chosen. The grid is the same around every tile, and a second layer of
 * grain is added after the swap so the tile edges carry no copy artefacts.
 *
 * @phpstan-type Tile array{col: int, row: int}
 */
final class Swap
{
    public const WIDTH = 360;
    public const HEIGHT = 216;
    public const COLUMNS = 5;
    public const ROWS = 3;
    /** Two taps in the two wrong tiles; blind odds are 1 in C(15, 2) = 105. */
    public const TILES = self::COLUMNS * self::ROWS;

    private const TILE_WIDTH = 72; // WIDTH / COLUMNS
    private const TILE_HEIGHT = 72; // HEIGHT / ROWS
    /** The mean colour jump across the borders of the swapped tiles must reach this (sum of channels). */
    private const MIN_SEAM = 95;
    /** Grid line: [offset from the tile border, level, amount]. */
    private const GRID_LINE = [[-1, 0, 0.45], [0, 255, 0.6]];

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        $scene = new Raster(self::WIDTH, self::HEIGHT);
        Scene::paintBackground($scene, $rng, Families::structured());

        $best = null;
        for ($attempt = 0; $attempt < 100; ++$attempt) {
            $first = $rng->int(0, self::TILES - 1);
            $second = $rng->int(0, self::TILES - 1);
            if ($first === $second) {
                continue;
            }
            $a = ['col' => $first % self::COLUMNS, 'row' => intdiv($first, self::COLUMNS)];
            $b = ['col' => $second % self::COLUMNS, 'row' => intdiv($second, self::COLUMNS)];
            self::swapTiles($scene, $a, $b);
            $seam = self::seamScore($scene, [$a, $b]);
            self::swapTiles($scene, $a, $b);
            if ($best === null || $seam > $best['seam']) {
                $best = ['a' => $a, 'b' => $b, 'seam' => $seam];
            }
            if ($seam >= self::MIN_SEAM) {
                break;
            }
        }
        if ($best === null) {
            throw new RuntimeException('swap tiles could not be chosen');
        }
        self::swapTiles($scene, $best['a'], $best['b']);

        // The grid: a light line with a dark one beside it, the same around every tile.
        for ($col = 1; $col < self::COLUMNS; ++$col) {
            for ($y = 0; $y < self::HEIGHT; ++$y) {
                foreach (self::GRID_LINE as [$offset, $level, $amount]) {
                    self::blend($scene, $col * self::TILE_WIDTH + $offset, $y, $level, $amount);
                }
            }
        }
        for ($row = 1; $row < self::ROWS; ++$row) {
            for ($x = 0; $x < self::WIDTH; ++$x) {
                foreach (self::GRID_LINE as [$offset, $level, $amount]) {
                    self::blend($scene, $x, $row * self::TILE_HEIGHT + $offset, $level, $amount);
                }
            }
        }
        $scene->addGrain($rng->pixelNoise(), $rng->range($rng->style->grain) / 2);
        Png::snapToPalette($scene, true, $rng->style->ditherPhase);

        return new GeneratedPuzzle(
            type: PuzzleType::Swap,
            image: Png::encodeIndexed($scene),
            width: self::WIDTH,
            height: self::HEIGHT,
            answer: [
                'kind' => 'swap',
                'columns' => self::COLUMNS,
                'rows' => self::ROWS,
                'tileWidth' => self::TILE_WIDTH,
                'tileHeight' => self::TILE_HEIGHT,
                'a' => $best['a'],
                'b' => $best['b'],
            ],
            count: 2,
            columns: self::COLUMNS,
            rows: self::ROWS,
        );
    }

    private static function blend(Raster $scene, int $x, int $y, int $level, float $amount): void
    {
        $at = ($y * self::WIDTH + $x) * 4;
        for ($k = 0; $k < 3; ++$k) {
            $scene->data[$at + $k] = Num::byte($scene->data[$at + $k] * (1 - $amount) + $level * $amount);
        }
    }

    /** Colour distance (sum over channels) between two pixels at data offsets. */
    private static function pixelDistance(Raster $raster, int $at, int $other): int
    {
        return abs($raster->data[$at] - $raster->data[$other])
            + abs($raster->data[$at + 1] - $raster->data[$other + 1])
            + abs($raster->data[$at + 2] - $raster->data[$other + 2]);
    }

    /**
     * How visible the break is: the mean colour jump across the borders between a tile and its
     * neighbours (the two swapped tiles' shared border, if any, is not counted). Measured after the
     * swap; a picture that continues smoothly across the border scores low.
     *
     * @param list<Tile> $tiles
     */
    private static function seamScore(Raster $raster, array $tiles): float|int
    {
        $total = 0;
        $count = 0;
        $w = $raster->width;
        $isTile = static function (int $c, int $r) use ($tiles): bool {
            foreach ($tiles as $tile) {
                if ($tile['col'] === $c && $tile['row'] === $r) {
                    return true;
                }
            }

            return false;
        };
        foreach ($tiles as ['col' => $col, 'row' => $row]) {
            $x0 = $col * self::TILE_WIDTH;
            $y0 = $row * self::TILE_HEIGHT;
            if ($col > 0 && !$isTile($col - 1, $row)) {
                for ($y = $y0; $y < $y0 + self::TILE_HEIGHT; $y += 2) {
                    $total += self::pixelDistance($raster, ($y * $w + $x0) * 4, ($y * $w + $x0 - 1) * 4);
                    ++$count;
                }
            }
            if ($col < self::COLUMNS - 1 && !$isTile($col + 1, $row)) {
                for ($y = $y0; $y < $y0 + self::TILE_HEIGHT; $y += 2) {
                    $total += self::pixelDistance(
                        $raster,
                        ($y * $w + $x0 + self::TILE_WIDTH - 1) * 4,
                        ($y * $w + $x0 + self::TILE_WIDTH) * 4,
                    );
                    ++$count;
                }
            }
            if ($row > 0 && !$isTile($col, $row - 1)) {
                for ($x = $x0; $x < $x0 + self::TILE_WIDTH; $x += 2) {
                    $total += self::pixelDistance($raster, ($y0 * $w + $x) * 4, (($y0 - 1) * $w + $x) * 4);
                    ++$count;
                }
            }
            if ($row < self::ROWS - 1 && !$isTile($col, $row + 1)) {
                for ($x = $x0; $x < $x0 + self::TILE_WIDTH; $x += 2) {
                    $total += self::pixelDistance(
                        $raster,
                        (($y0 + self::TILE_HEIGHT - 1) * $w + $x) * 4,
                        (($y0 + self::TILE_HEIGHT) * $w + $x) * 4,
                    );
                    ++$count;
                }
            }
        }

        return $count === 0 ? 0 : $total / $count;
    }

    /**
     * Exchanges the pixels of two tiles in place.
     *
     * @param Tile $a
     * @param Tile $b
     */
    private static function swapTiles(Raster $raster, array $a, array $b): void
    {
        for ($y = 0; $y < self::TILE_HEIGHT; ++$y) {
            for ($x = 0; $x < self::TILE_WIDTH; ++$x) {
                $from = (($a['row'] * self::TILE_HEIGHT + $y) * $raster->width + $a['col'] * self::TILE_WIDTH + $x) * 4;
                $to = (($b['row'] * self::TILE_HEIGHT + $y) * $raster->width + $b['col'] * self::TILE_WIDTH + $x) * 4;
                for ($k = 0; $k < 3; ++$k) {
                    $held = $raster->data[$from + $k];
                    $raster->data[$from + $k] = $raster->data[$to + $k];
                    $raster->data[$to + $k] = $held;
                }
            }
        }
    }
}
