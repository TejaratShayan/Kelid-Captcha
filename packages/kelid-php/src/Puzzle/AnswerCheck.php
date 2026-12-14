<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use TejaratShayan\Kelid\Challenge\Solution;
use TejaratShayan\Kelid\Motion\JsHypot;

/**
 * Is the answer inside the tolerance window? Pure; the caller has already matched the type. The
 * result says nothing about why it failed and is never shown to the client.
 *
 * @phpstan-import-type Answer from PuzzleAnswer
 */
final class AnswerCheck
{
    private function __construct() {}

    /** Shortest distance between two angles in degrees (0..180); NaN when an angle is not finite. */
    public static function angleDistance(float|int $a, float|int $b): float
    {
        $diff = fmod(fmod((float) $a - (float) $b, 360.0) + 360.0, 360.0);
        if (is_nan($diff)) {
            return NAN;
        }

        return min($diff, 360.0 - $diff);
    }

    /**
     * @param Answer $answer
     */
    public static function isCorrect(array $answer, Solution $solution): bool
    {
        switch ($answer['kind']) {
            case 'slider':
                // A stale client sends only `x`: `y` is missing and the answer is simply wrong.
                return self::finite($solution->x)
                    && self::finite($solution->y)
                    && JsHypot::of($solution->x - $answer['x'], $solution->y - $answer['y']) <= $answer['tolerance'];
            case 'rotate':
            case 'ring':
                // The picture was shown turned by `shownAngle`; upright again when the sum is 0 (mod 360).
                return self::finite($solution->angle)
                    && self::angleDistance($answer['shownAngle'] + $solution->angle, 0) <= $answer['tolerance'];
            case 'swap':
                $tiles = self::tilesOf($answer, $solution->taps);
                if ($tiles === null) {
                    return false;
                }
                [$first, $second] = $tiles;

                return (self::same($first, $answer['a']) && self::same($second, $answer['b']))
                    || (self::same($first, $answer['b']) && self::same($second, $answer['a']));
            case 'pair':
                $taps = $solution->taps;
                if ($taps === null || count($taps) !== 2) {
                    return false;
                }
                [$p, $q] = $taps;
                [$t0, $t1] = $answer['targets'];
                $tolerance = $answer['tolerance'];

                return (self::near($p, $t0, $tolerance) && self::near($q, $t1, $tolerance))
                    || (self::near($p, $t1, $tolerance) && self::near($q, $t0, $tolerance));
            case 'shadow':
            case 'keypath':
                $taps = $solution->taps;
                if ($taps === null || count($taps) !== 2) {
                    return false;
                }
                [$grab, $drop] = $taps;

                return self::near($grab, $answer['from'], $answer['fromTolerance'])
                    && self::near($drop, $answer['to'], $answer['toTolerance']);
            case 'icons':
                $taps = $solution->taps;
                if ($taps === null || count($taps) !== count($answer['targets'])) {
                    return false;
                }
                foreach ($answer['targets'] as $index => $target) {
                    if (!self::near($taps[$index], $target, $answer['tolerance'])) {
                        return false;
                    }
                }

                return true;
            case 'gobang':
                $tiles = self::tilesOf($answer, $solution->taps);
                if ($tiles === null) {
                    return false;
                }
                [$first, $second] = $tiles;

                return self::same($first, $answer['from']) && self::same($second, $answer['to']);
            case 'odd':
                $taps = $solution->taps;
                if ($taps === null || count($taps) !== 1) {
                    return false;
                }

                return self::near($taps[0], $answer['target'], $answer['tolerance']);
            case 'scale':
                return self::finite($solution->scale)
                    && abs($solution->scale - $answer['targetScale']) <= $answer['tolerance'];
            case 'accessible':
                return $solution->text !== null
                    && Accessible::normalize($solution->text) === $answer['expected'];
        }
    }

    /** @phpstan-assert-if-true float $value */
    private static function finite(?float $value): bool
    {
        return $value !== null && is_finite($value);
    }

    /** @param array{x: int|float, y: int|float} $target */
    private static function near(Point $tap, array $target, int|float $tolerance): bool
    {
        return JsHypot::of($tap->x - $target['x'], $tap->y - $target['y']) <= $tolerance;
    }

    /**
     * @param array{col: float|int, row: float|int} $a
     * @param array{col: float|int, row: float|int} $b
     */
    private static function same(array $a, array $b): bool
    {
        return $a['col'] == $b['col'] && $a['row'] == $b['row'];
    }

    /**
     * The tiles under two taps; null unless there are exactly two taps inside the picture. A tile
     * index stays a float so a non-finite or absurd coordinate is simply outside, as in JavaScript.
     *
     * @param array{columns: int|float, rows: int|float, tileWidth: int|float, tileHeight: int|float} $answer
     * @param list<Point>|null $taps
     *
     * @return array{array{col: float, row: float}, array{col: float, row: float}}|null
     */
    private static function tilesOf(array $answer, ?array $taps): ?array
    {
        if ($taps === null || count($taps) !== 2) {
            return null;
        }
        $tiles = [];
        foreach ($taps as $tap) {
            $col = floor(fdiv($tap->x, (float) $answer['tileWidth']));
            $row = floor(fdiv($tap->y, (float) $answer['tileHeight']));
            if (!($col >= 0 && $col < $answer['columns'] && $row >= 0 && $row < $answer['rows'])) {
                return null;
            }
            $tiles[] = ['col' => $col, 'row' => $row];
        }

        return [$tiles[0], $tiles[1]];
    }
}
