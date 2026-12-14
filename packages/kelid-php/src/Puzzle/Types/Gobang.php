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
use TejaratShayan\Kelid\Puzzle\Style;

/**
 * 3-in-a-Row Lineup (Gobang style): a clean 4x4 board where two matching pieces already sit on a
 * line with one empty slot (`to`), and the third matching piece sits elsewhere (`from`). The user
 * moves `from` onto `to` (drag, tap-tap, or arrow keys) to complete the 3-in-a-row.
 *
 * @phpstan-type Cell array{col: int, row: int}
 */
final class Gobang
{
    public const SIZE = 240;
    public const COLS = 4;
    public const ROWS = 4;

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        $size = self::SIZE;
        $tileW = $size / self::COLS;
        $tileH = $size / self::ROWS;

        // Pick target winning line and which cell in it is empty (`to`).
        $targetLine = $rng->pick(self::linesOfThree());
        $emptyIdx = $rng->int(0, 2);
        $to = $targetLine[$emptyIdx];
        $placedTarget = [];
        $lineKeys = [];
        foreach ($targetLine as $index => $cell) {
            $lineKeys[self::keyOf($cell)] = true;
            if ($index !== $emptyIdx) {
                $placedTarget[] = $cell;
            }
        }

        // Pick `from` cell off the winning line, not collinearly extending it into an accidental 3-in-a-row.
        $allCells = [];
        for ($row = 0; $row < self::ROWS; ++$row) {
            for ($col = 0; $col < self::COLS; ++$col) {
                if (!isset($lineKeys[self::keyOf(['col' => $col, 'row' => $row])])) {
                    $allCells[] = ['col' => $col, 'row' => $row];
                }
            }
        }
        $offLine = $rng->shuffle($allCells);
        $from = $offLine[0];

        // Pick distinct glyphs & vibrant colours: 1 target kind + distractor kinds (each placed once,
        // so no distractor ever forms a 2-in-a-row that could confuse the user).
        $glyphs = $rng->shuffle(Style::allowedGlyphs($rng->style, IconKind::cases()));
        $targetKind = $glyphs[0];
        $baseHue = $rng->between(0, 360);

        $board = new Raster($size, $size);
        $boardHue = Num::mod($baseHue + 180, 360);
        $bgA = Color::hsl($boardHue, 0.22, 0.88);
        $bgB = Color::hsl($boardHue, 0.2, 0.81);
        $board->linearGradient($bgA, $bgB, M_PI / 4);

        // Draw crisp 4x4 board tiles with subtle alternating checkerboard shading and rounded sockets.
        $borderCol = Color::darker($bgB, 0.25);
        for ($row = 0; $row < self::ROWS; ++$row) {
            for ($col = 0; $col < self::COLS; ++$col) {
                $x = $col * $tileW;
                $y = $row * $tileH;
                $cellCol = ($row + $col) % 2 === 0 ? Color::lighter($bgA, 0.15) : Color::darker($bgA, 0.05);
                Draw::rect($board, $x + 2, $y + 2, $tileW - 4, $tileH - 4, $cellCol);
                Draw::disc($board, $x + $tileW / 2, $y + $tileH / 2, 18, Color::darker($cellCol, 0.12), 0.35);
            }
        }
        for ($i = 1; $i < self::COLS; ++$i) {
            Draw::line($board, new Point($i * $tileW, 0), new Point($i * $tileW, $size), 1.5, $borderCol, 0.65);
        }
        for ($i = 1; $i < self::ROWS; ++$i) {
            Draw::line($board, new Point(0, $i * $tileH), new Point($size, $i * $tileH), 1.5, $borderCol, 0.65);
        }

        // Place the 2 anchored target pieces + the 1 movable target piece (`from`).
        foreach ([...$placedTarget, $from] as $cell) {
            self::placePiece($board, $rng, $cell, $targetKind, $rng->between(0, 360));
        }

        // Place single-occurrence distractor pieces so no distractor ever has 2-in-a-row.
        $distractorCells = array_slice($offLine, 1, $rng->int(6, 8) - 1);
        foreach ($distractorCells as $idx => $cell) {
            self::placePiece($board, $rng, $cell, $glyphs[1 + $idx], Num::mod($baseHue + 60 + $idx * 52, 360));
        }

        $board->addGrain($rng->pixelNoise(), $rng->between(3, 6));
        Png::snapToPalette($board, true, $rng->style->ditherPhase);

        return new GeneratedPuzzle(
            type: PuzzleType::Gobang,
            image: Png::encodeIndexed($board),
            width: $size,
            height: $size,
            answer: [
                'kind' => 'gobang',
                'columns' => self::COLS,
                'rows' => self::ROWS,
                'tileWidth' => $tileW,
                'tileHeight' => $tileH,
                'from' => $from,
                'to' => $to,
            ],
            count: 2,
            columns: self::COLS,
            rows: self::ROWS,
        );
    }

    /**
     * Every piece gets its own colour, a slight turn and size: the three matching pieces are the
     * same glyph only, so comparing pixels or picking out one colour does not find them.
     *
     * @param Cell $cell
     */
    private static function placePiece(Raster $board, Rng $rng, array $cell, IconKind $kind, float|int $hue): void
    {
        $tileW = self::SIZE / self::COLS;
        $tileH = self::SIZE / self::ROWS;
        $cx = $cell['col'] * $tileW + $tileW / 2;
        $cy = $cell['row'] * $tileH + $tileH / 2;
        $color = Glyph::iconColor($rng, $hue);
        Glyph::drawIcon(
            $board,
            new Icon($kind, $color),
            $cx,
            $cy,
            $rng->between(15.5, 18),
            $rng->between(-0.3, 0.3),
            false,
            $rng->style,
        );
    }

    /**
     * All 3-in-a-row lines (horizontal, vertical, diagonal) on a 4x4 grid.
     *
     * @return list<array{Cell, Cell, Cell}>
     */
    private static function linesOfThree(): array
    {
        $lines = [];
        for ($r = 0; $r < self::ROWS; ++$r) {
            for ($c = 0; $c <= self::COLS - 3; ++$c) {
                $lines[] = [
                    ['col' => $c, 'row' => $r],
                    ['col' => $c + 1, 'row' => $r],
                    ['col' => $c + 2, 'row' => $r],
                ];
            }
        }
        for ($c = 0; $c < self::COLS; ++$c) {
            for ($r = 0; $r <= self::ROWS - 3; ++$r) {
                $lines[] = [
                    ['col' => $c, 'row' => $r],
                    ['col' => $c, 'row' => $r + 1],
                    ['col' => $c, 'row' => $r + 2],
                ];
            }
        }
        for ($r = 0; $r <= self::ROWS - 3; ++$r) {
            for ($c = 0; $c <= self::COLS - 3; ++$c) {
                $lines[] = [
                    ['col' => $c, 'row' => $r],
                    ['col' => $c + 1, 'row' => $r + 1],
                    ['col' => $c + 2, 'row' => $r + 2],
                ];
                $lines[] = [
                    ['col' => $c + 2, 'row' => $r],
                    ['col' => $c + 1, 'row' => $r + 1],
                    ['col' => $c, 'row' => $r + 2],
                ];
            }
        }

        return $lines;
    }

    /**
     * @param Cell $cell
     */
    private static function keyOf(array $cell): string
    {
        return $cell['col'] . ',' . $cell['row'];
    }
}
