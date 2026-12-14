<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use Closure;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Types\Gobang;
use TejaratShayan\Kelid\Puzzle\Types\Keypath;
use TejaratShayan\Kelid\Puzzle\Types\Odd;
use TejaratShayan\Kelid\Puzzle\Types\Pair;
use TejaratShayan\Kelid\Puzzle\Types\Ring;
use TejaratShayan\Kelid\Puzzle\Types\Rotate;
use TejaratShayan\Kelid\Puzzle\Types\Scale;
use TejaratShayan\Kelid\Puzzle\Types\Shadow;
use TejaratShayan\Kelid\Puzzle\Types\Slider;
use TejaratShayan\Kelid\Puzzle\Types\Swap;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

final class PuzzleTypesTest extends TestCase
{
    private const PNG_SIGNATURE = "\x89PNG\r\n\x1a\n";

    /**
     * @return iterable<string, array{Closure(Rng): GeneratedPuzzle, PuzzleType, int, int, list<string>}>
     */
    public static function types(): iterable
    {
        yield 'slider' => [Slider::generate(...), PuzzleType::Slider, Slider::WIDTH, Slider::HEIGHT, ['kind', 'x', 'y', 'size', 'start', 'tolerance']];
        yield 'rotate' => [Rotate::generate(...), PuzzleType::Rotate, Rotate::SIZE, Rotate::SIZE, ['kind', 'shownAngle', 'tolerance']];
        yield 'swap' => [Swap::generate(...), PuzzleType::Swap, Swap::WIDTH, Swap::HEIGHT, ['kind', 'columns', 'rows', 'tileWidth', 'tileHeight', 'a', 'b']];
        yield 'pair' => [Pair::generate(...), PuzzleType::Pair, Pair::WIDTH, Pair::HEIGHT, ['kind', 'targets', 'tolerance']];
        yield 'shadow' => [Shadow::generate(...), PuzzleType::Shadow, Shadow::WIDTH, Shadow::HEIGHT, ['kind', 'from', 'to', 'fromTolerance', 'toTolerance']];
        yield 'ring' => [Ring::generate(...), PuzzleType::Ring, Ring::SIZE, Ring::SIZE, ['kind', 'shownAngle', 'tolerance']];
        yield 'gobang' => [Gobang::generate(...), PuzzleType::Gobang, Gobang::SIZE, Gobang::SIZE, ['kind', 'columns', 'rows', 'tileWidth', 'tileHeight', 'from', 'to']];
        yield 'odd' => [Odd::generate(...), PuzzleType::Odd, Odd::WIDTH, Odd::HEIGHT, ['kind', 'target', 'tolerance']];
        yield 'scale' => [Scale::generate(...), PuzzleType::Scale, Scale::WIDTH, Scale::HEIGHT, ['kind', 'targetScale', 'tolerance']];
        yield 'keypath' => [Keypath::generate(...), PuzzleType::Keypath, Keypath::WIDTH, Keypath::HEIGHT, ['kind', 'from', 'to', 'fromTolerance', 'toTolerance']];
    }

    /**
     * @param Closure(Rng): GeneratedPuzzle $generate
     * @param list<string> $keys
     */
    #[DataProvider('types')]
    public function testGeneratesAPngWithTheDocumentedAnswerShape(Closure $generate, PuzzleType $type, int $width, int $height, array $keys): void
    {
        $puzzle = $generate(new SeededRng(7));

        self::assertSame($type, $puzzle->type);
        self::assertSame($width, $puzzle->width);
        self::assertSame($height, $puzzle->height);
        self::assertStringStartsWith(self::PNG_SIGNATURE, $puzzle->image);
        self::assertSame($keys, array_keys($puzzle->answer), 'the key order of the answer is part of its signature');
        self::assertSame($type->value, $puzzle->answer['kind']);
    }

    /** @param Closure(Rng): GeneratedPuzzle $generate */
    #[DataProvider('types')]
    public function testIsDeterministicForASeededRng(Closure $generate): void
    {
        $a = $generate(new SeededRng(11));
        $b = $generate(new SeededRng(11));

        self::assertSame($a->image, $b->image);
        self::assertSame($a->piece, $b->piece);
        self::assertSame($a->answer, $b->answer);
    }

    public function testSliderBoundsAndPieceSprite(): void
    {
        foreach ([1, 2, 3] as $seed) {
            $puzzle = Slider::generate(new SeededRng($seed));
            $frame = $puzzle->pieceWidth;

            self::assertNotNull($frame);
            self::assertSame($frame, $puzzle->pieceHeight);
            self::assertNotNull($puzzle->piece);
            self::assertStringStartsWith(self::PNG_SIGNATURE, $puzzle->piece);
            self::assertSame($frame, $puzzle->answer['size']);
            $x = $puzzle->answer['x'];
            $y = $puzzle->answer['y'];
            self::assertIsInt($x);
            self::assertIsInt($y);
            self::assertGreaterThan(0, $x + $frame / 2);
            self::assertLessThan(Slider::WIDTH, $x + $frame / 2);
            self::assertGreaterThan(0, $y + $frame / 2);
            self::assertLessThan(Slider::HEIGHT, $y + $frame / 2);
            self::assertGreaterThanOrEqual(2, count($puzzle->decoys ?? []));
            self::assertLessThanOrEqual(3, count($puzzle->decoys ?? []));
            self::assertSame(
                ['x' => Slider::START_MARGIN, 'y' => Slider::HEIGHT + Slider::START_MARGIN],
                $puzzle->answer['start'],
            );
        }
    }

    public function testRotateAndRingStartFarFromUpright(): void
    {
        foreach ([1, 2, 3] as $seed) {
            foreach ([Rotate::generate(new SeededRng($seed)), Ring::generate(new SeededRng($seed))] as $puzzle) {
                self::assertGreaterThanOrEqual(42, $puzzle->answer['shownAngle']);
                self::assertLessThanOrEqual(318, $puzzle->answer['shownAngle']);
                self::assertSame(8, $puzzle->answer['tolerance']);
            }
        }
        $ring = Ring::generate(new SeededRng(1));
        self::assertSame(Ring::INNER_SIZE, $ring->pieceWidth);
        self::assertNotNull($ring->piece);
    }

    public function testSwapExchangesTwoDifferentTilesOfTheGrid(): void
    {
        foreach ([1, 2, 3, 4] as $seed) {
            $puzzle = Swap::generate(new SeededRng($seed));
            /** @var array{col: int, row: int} $a */
            $a = $puzzle->answer['a'];
            /** @var array{col: int, row: int} $b */
            $b = $puzzle->answer['b'];

            self::assertNotSame($a, $b);
            foreach ([$a, $b] as $tile) {
                self::assertGreaterThanOrEqual(0, $tile['col']);
                self::assertLessThan(Swap::COLUMNS, $tile['col']);
                self::assertGreaterThanOrEqual(0, $tile['row']);
                self::assertLessThan(Swap::ROWS, $tile['row']);
            }
            self::assertSame(2, $puzzle->count);
            self::assertSame(Swap::COLUMNS, $puzzle->columns);
        }
    }

    public function testPairTwinsAreFarApartInsideThePicture(): void
    {
        foreach ([1, 2, 3, 4] as $seed) {
            $puzzle = Pair::generate(new SeededRng($seed));
            /** @var list<array{x: int, y: int}> $targets */
            $targets = $puzzle->answer['targets'];

            self::assertCount(2, $targets);
            self::assertGreaterThan(90, hypot($targets[0]['x'] - $targets[1]['x'], $targets[0]['y'] - $targets[1]['y']));
            foreach ($targets as $target) {
                self::assertGreaterThanOrEqual(0, $target['x']);
                self::assertLessThanOrEqual(Pair::WIDTH, $target['x']);
                self::assertGreaterThanOrEqual(0, $target['y']);
                self::assertLessThanOrEqual(Pair::HEIGHT, $target['y']);
            }
        }
    }

    public function testGobangAnswerIsACellOffTheBoardLineAndAnEmptySlot(): void
    {
        foreach ([1, 2, 3, 4, 5] as $seed) {
            $puzzle = Gobang::generate(new SeededRng($seed));
            /** @var array{col: int, row: int} $from */
            $from = $puzzle->answer['from'];
            /** @var array{col: int, row: int} $to */
            $to = $puzzle->answer['to'];

            self::assertNotSame($from, $to);
            foreach ([$from, $to] as $cell) {
                self::assertGreaterThanOrEqual(0, $cell['col']);
                self::assertLessThan(Gobang::COLS, $cell['col']);
                self::assertGreaterThanOrEqual(0, $cell['row']);
                self::assertLessThan(Gobang::ROWS, $cell['row']);
            }
            self::assertSame(60, $puzzle->answer['tileWidth']);
        }
    }

    public function testScaleTargetStaysInTheSliderRangeAwayFromTheStart(): void
    {
        foreach ([1, 2, 3, 4, 5, 6, 7, 8] as $seed) {
            $puzzle = Scale::generate(new SeededRng($seed));
            /** @var float $target */
            $target = $puzzle->answer['targetScale'];

            self::assertGreaterThanOrEqual(0.5, $target);
            self::assertLessThanOrEqual(1.55, $target);
            self::assertGreaterThanOrEqual(0.15, abs($target - 1.0) - 0.0005);
            self::assertNotNull($puzzle->piece);
            self::assertSame(Scale::PIECE_SIZE, $puzzle->pieceWidth);
            self::assertSame(round($target, 3), $target, 'rounded to three decimals like toFixed(3)');
        }
    }

    public function testShadowAndKeypathAnswersLieInsideThePicture(): void
    {
        foreach ([1, 2, 3] as $seed) {
            $shadow = Shadow::generate(new SeededRng($seed));
            $keypath = Keypath::generate(new SeededRng($seed));
            foreach ([[$shadow, Shadow::WIDTH, Shadow::HEIGHT], [$keypath, Keypath::WIDTH, Keypath::HEIGHT]] as [$puzzle, $w, $h]) {
                foreach (['from', 'to'] as $key) {
                    /** @var array{x: int, y: int} $point */
                    $point = $puzzle->answer[$key];
                    self::assertGreaterThan(0, $point['x']);
                    self::assertLessThan($w, $point['x']);
                    self::assertGreaterThan(0, $point['y']);
                    self::assertLessThan($h, $point['y']);
                }
            }
        }
    }

    public function testOddTargetIsOneSpotInsideThePicture(): void
    {
        $puzzle = Odd::generate(new SeededRng(3));
        /** @var array{x: int, y: int} $target */
        $target = $puzzle->answer['target'];

        self::assertSame(1, $puzzle->count);
        self::assertGreaterThan(0, $target['x']);
        self::assertLessThan(Odd::WIDTH, $target['x']);
        self::assertGreaterThan(0, $target['y']);
        self::assertLessThan(Odd::HEIGHT, $target['y']);
    }

    public function testTheProductionRngDrawsDifferentPicturesEachTime(): void
    {
        self::assertNotSame(Odd::generate(new Rng())->image, Odd::generate(new Rng())->image);
    }
}
