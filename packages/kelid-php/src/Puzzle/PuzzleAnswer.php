<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Documentation type of what the server keeps to judge an answer (a plain associative array whose
 * key order is the one of the reference implementation: the answer is signed over its JSON form).
 *
 * @phpstan-type XY array{x: int|float, y: int|float}
 * @phpstan-type Cell array{col: int, row: int}
 * @phpstan-type Answer array{
 *     kind: 'slider', x: int|float, y: int|float, size: int|float, start: XY, tolerance: int|float
 * }|array{
 *     kind: 'rotate', shownAngle: int|float, tolerance: int|float
 * }|array{
 *     kind: 'icons', targets: list<XY>, tolerance: int|float
 * }|array{
 *     kind: 'swap', columns: int, rows: int, tileWidth: int|float, tileHeight: int|float, a: Cell, b: Cell
 * }|array{
 *     kind: 'pair', targets: list<XY>, tolerance: int|float
 * }|array{
 *     kind: 'shadow', from: XY, to: XY, fromTolerance: int|float, toTolerance: int|float
 * }|array{
 *     kind: 'ring', shownAngle: int|float, tolerance: int|float
 * }|array{
 *     kind: 'gobang', columns: int, rows: int, tileWidth: int|float, tileHeight: int|float, from: Cell, to: Cell
 * }|array{
 *     kind: 'odd', target: XY, tolerance: int|float
 * }|array{
 *     kind: 'scale', targetScale: int|float, tolerance: int|float
 * }|array{
 *     kind: 'keypath', from: XY, to: XY, fromTolerance: int|float, toTolerance: int|float
 * }|array{
 *     kind: 'accessible', expected: string
 * }
 */
final class PuzzleAnswer
{
    private function __construct() {}
}
