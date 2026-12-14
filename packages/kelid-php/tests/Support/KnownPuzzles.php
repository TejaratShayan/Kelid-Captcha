<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use TejaratShayan\Kelid\Challenge\IssuedChallenge;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Motion\TraceSample;
use TejaratShayan\Kelid\Pow\ProofOfWork;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Point;

/**
 * Puzzles of a known answer per type (the `puzzleSource` seam) and what a person who solved them
 * sends: a port of `test/support.ts` of the reference implementation.
 */
final class KnownPuzzles
{
    private int $solves = 0;

    /** The fake source: a tiny "picture" and the fixed answer of the type. */
    public static function source(PuzzleType $type): GeneratedPuzzle
    {
        $image = 'png-bytes';

        return match ($type) {
            PuzzleType::Slider => new GeneratedPuzzle(
                $type,
                $image,
                320,
                160,
                ['kind' => 'slider', 'x' => 180, 'y' => 60, 'size' => 70, 'start' => ['x' => 6, 'y' => 166], 'tolerance' => 6],
                piece: 'piece',
                pieceWidth: 70,
                pieceHeight: 70,
            ),
            PuzzleType::Rotate => new GeneratedPuzzle(
                $type,
                $image,
                192,
                192,
                ['kind' => 'rotate', 'shownAngle' => 100, 'tolerance' => 10],
            ),
            PuzzleType::Icons => new GeneratedPuzzle(
                $type,
                $image,
                340,
                210,
                ['kind' => 'icons', 'targets' => [['x' => 60, 'y' => 90], ['x' => 200, 'y' => 120], ['x' => 130, 'y' => 170]], 'tolerance' => 17],
                count: 3,
            ),
            PuzzleType::Swap => new GeneratedPuzzle(
                $type,
                $image,
                360,
                216,
                ['kind' => 'swap', 'columns' => 5, 'rows' => 3, 'tileWidth' => 72, 'tileHeight' => 72, 'a' => ['col' => 1, 'row' => 0], 'b' => ['col' => 3, 'row' => 2]],
                count: 2,
                columns: 5,
                rows: 3,
            ),
            PuzzleType::Pair => new GeneratedPuzzle(
                $type,
                $image,
                360,
                240,
                ['kind' => 'pair', 'targets' => [['x' => 60, 'y' => 70], ['x' => 280, 'y' => 180]], 'tolerance' => 18],
                count: 2,
            ),
            PuzzleType::Shadow => new GeneratedPuzzle(
                $type,
                $image,
                360,
                250,
                ['kind' => 'shadow', 'from' => ['x' => 130, 'y' => 190], 'to' => ['x' => 220, 'y' => 60], 'fromTolerance' => 19, 'toTolerance' => 26],
                count: 2,
            ),
            PuzzleType::Ring => new GeneratedPuzzle(
                $type,
                $image,
                216,
                216,
                ['kind' => 'ring', 'shownAngle' => 120, 'tolerance' => 14],
                piece: 'piece',
                pieceWidth: 124,
                pieceHeight: 124,
            ),
            PuzzleType::Gobang => new GeneratedPuzzle(
                $type,
                $image,
                240,
                240,
                ['kind' => 'gobang', 'columns' => 4, 'rows' => 4, 'tileWidth' => 60, 'tileHeight' => 60, 'from' => ['col' => 0, 'row' => 3], 'to' => ['col' => 2, 'row' => 0]],
                count: 2,
                columns: 4,
                rows: 4,
            ),
            PuzzleType::Odd => new GeneratedPuzzle(
                $type,
                $image,
                360,
                220,
                ['kind' => 'odd', 'target' => ['x' => 210, 'y' => 110], 'tolerance' => 26],
                count: 1,
            ),
            PuzzleType::Scale => new GeneratedPuzzle(
                $type,
                $image,
                360,
                220,
                ['kind' => 'scale', 'targetScale' => 1.3, 'tolerance' => 0.11],
                piece: 'piece',
                pieceWidth: 128,
                pieceHeight: 128,
            ),
            PuzzleType::Keypath => new GeneratedPuzzle(
                $type,
                $image,
                360,
                220,
                ['kind' => 'keypath', 'from' => ['x' => 44, 'y' => 110], 'to' => ['x' => 316, 'y' => 176], 'fromTolerance' => 30, 'toTolerance' => 30],
                count: 2,
            ),
        };
    }

    /**
     * @param list<TraceSample> $trace
     *
     * @return list<array{t: int, x: float, y: float}>
     */
    public static function traceBody(array $trace): array
    {
        return array_map(static fn(TraceSample $s): array => ['t' => $s->t, 'x' => $s->x, 'y' => $s->y], $trace);
    }

    /**
     * What a person who solved the known puzzle of `$type` sends (without id and powNumber).
     *
     * @return array<string, mixed>
     */
    public static function humanAnswer(PuzzleType $type): array
    {
        $name = $type->value;

        switch ($type) {
            case PuzzleType::Slider:
                return ['type' => $name, 'x' => 182, 'y' => 62, 'trace' => self::traceBody(TraceFixtures::humanDrag(20, 205, seed: 11, fromY: 190, toY: 90))];
            case PuzzleType::Rotate:
                return ['type' => $name, 'angle' => 262, 'trace' => self::circle(TraceFixtures::humanDrag(0, 100, seed: 5, durationMs: 1200), 96, 60)];
            case PuzzleType::Icons:
                $taps = [['x' => 62, 'y' => 91], ['x' => 198, 'y' => 121], ['x' => 131, 'y' => 168]];

                return ['type' => $name, 'taps' => $taps, 'trace' => self::traceBody(TraceFixtures::humanTaps(array_map(
                    static fn(array $p): Point => new Point($p['x'], $p['y']),
                    $taps,
                )))];
            case PuzzleType::Swap:
                return ['type' => $name] + self::linkDrag(100, 30, 250, 170, 21);
            case PuzzleType::Pair:
                return ['type' => $name] + self::linkDrag(62, 72, 278, 178, 22);
            case PuzzleType::Shadow:
                return ['type' => $name] + self::linkDrag(128, 188, 222, 62, 23);
            case PuzzleType::Ring:
                return ['type' => $name, 'angle' => 240, 'trace' => self::circle(TraceFixtures::humanDrag(0, 100, seed: 6, durationMs: 1100), 108, 50)];
            case PuzzleType::Gobang:
                return ['type' => $name] + self::linkDrag(30, 210, 150, 30, 24);
            case PuzzleType::Odd:
                return ['type' => $name, 'taps' => [['x' => 212, 'y' => 109]], 'input' => 'pointer', 'trace' => [['t' => 0, 'x' => 212, 'y' => 109]]];
            case PuzzleType::Scale:
                return ['type' => $name, 'scale' => 1.3, 'input' => 'keyboard', 'trace' => [
                    ['t' => 0, 'x' => 105, 'y' => 0], ['t' => 180, 'x' => 115, 'y' => 0], ['t' => 360, 'x' => 125, 'y' => 0], ['t' => 540, 'x' => 130, 'y' => 0],
                ]];
            case PuzzleType::Keypath:
                return ['type' => $name] + self::linkDrag(44, 110, 316, 176, 25);
        }
    }

    /**
     * A solved answer plus the proof of work of a challenge. Every call gets its own timing, as every
     * real attempt does: otherwise two solves of one type would send the same trace and the server's
     * replay check would (rightly) refuse the second.
     *
     * @param array<string, mixed> $overrides
     *
     * @return array<string, mixed>
     */
    public function solve(IssuedChallenge $challenge, array $overrides = []): array
    {
        $powNumber = self::powNumber($challenge);
        if ($challenge->type === null) {
            return $overrides + ['id' => $challenge->id, 'powNumber' => $powNumber];
        }
        $answer = self::humanAnswer($challenge->type);
        ++$this->solves;
        if (isset($answer['trace']) && is_array($answer['trace'])) {
            $drift = 0;
            foreach ($answer['trace'] as $index => $sample) {
                if ($index > 0) {
                    $drift += crc32($this->solves . '/' . $index) % 3;
                }
                /** @var array{t: int, x: float|int, y: float|int} $sample */
                $answer['trace'][$index] = ['t' => $sample['t'] + $drift, 'x' => $sample['x'], 'y' => $sample['y']];
            }
        }

        return $overrides + ['id' => $challenge->id, 'powNumber' => $powNumber] + $answer;
    }

    public static function powNumber(IssuedChallenge $challenge): int
    {
        if ($challenge->pow === null) {
            return 0;
        }

        return ProofOfWork::solve($challenge->pow['salt'], $challenge->pow['challenge'], $challenge->pow['maxNumber']) ?? 0;
    }

    /**
     * @param list<TraceSample> $drag
     *
     * @return list<array{t: int, x: float, y: float}>
     */
    private static function circle(array $drag, float $centre, float $radius): array
    {
        return array_map(static fn(TraceSample $s): array => [
            't' => $s->t,
            'x' => $centre + $radius * cos($s->x / 50),
            'y' => $centre + $radius * sin($s->x / 50),
        ], $drag);
    }

    /**
     * A drag whose first and last samples are the claimed points.
     *
     * @return array<string, mixed>
     */
    private static function linkDrag(float $fromX, float $fromY, float $toX, float $toY, int $seed): array
    {
        $trace = TraceFixtures::humanDrag($fromX, $toX, seed: $seed, durationMs: 1000, fromY: $fromY, toY: $toY);
        $first = $trace[0];
        $last = $trace[count($trace) - 1];

        return [
            'taps' => [['x' => $first->x, 'y' => $first->y], ['x' => $last->x, 'y' => $last->y]],
            'input' => 'pointer',
            'trace' => self::traceBody($trace),
        ];
    }
}
