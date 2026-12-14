<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Challenge\SolutionParser;
use TejaratShayan\Kelid\Puzzle\AnswerCheck;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;

/**
 * Port of test/puzzle-guess.test.ts. Blind-guess odds: a bot that never looks at the picture and
 * submits answers drawn from the whole input space the widget offers. The solutions go through
 * the real parser, so a guess outside the accepted bounds counts as a miss like on the server.
 */
final class BlindGuessTest extends TestCase
{
    private const GUESSES = 20_000;

    /** Scale slider range of the widget (packages/web/src/puzzles/scale.ts). */
    private const SCALE_RANGE = [0.45, 1.6];

    private const ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    protected function setUp(): void
    {
        mt_srand(20240607);
    }

    private static function between(float $min, float $max): float
    {
        return $min + mt_rand() / mt_getrandmax() * ($max - $min);
    }

    /**
     * @param array<string, mixed> $answer
     * @param callable(): array<string, mixed> $guess
     */
    private static function rate(array $answer, callable $guess, int $guesses = self::GUESSES): float
    {
        $hits = 0;
        for ($i = 0; $i < $guesses; ++$i) {
            $solution = SolutionParser::parse(['id' => self::ID, 'type' => $answer['kind']] + $guess());
            if ($solution !== null && AnswerCheck::isCorrect($answer, $solution)) {
                ++$hits;
            }
        }

        return $hits / $guesses;
    }

    /** @return array{float, float} expected rate and five standard deviations of the estimate */
    private static function bound(float $p, int $n = self::GUESSES): array
    {
        return [$p, 5 * sqrt($p * (1 - $p) / $n)];
    }

    /** @return array<string, mixed> */
    private static function answerOf(PuzzleType $type): array
    {
        return KnownPuzzles::source($type)->answer;
    }

    /** @return callable(int): callable(): array<string, mixed> */
    private static function taps(int $width, int $height): callable
    {
        return static fn(int $n): callable => static fn(): array => ['taps' => array_map(
            static fn(): array => ['x' => self::between(0, $width), 'y' => self::between(0, $height)],
            range(1, $n),
        )];
    }

    public function testRotateAndRingAreAsLikelyAsTheToleranceWindowOfTheCircle(): void
    {
        foreach ([PuzzleType::Rotate, PuzzleType::Ring] as $type) {
            $answer = self::answerOf($type);
            $rate = self::rate($answer, static fn(): array => ['angle' => self::between(0, 360)]);
            [$expected, $margin] = self::bound(2 * $answer['tolerance'] / 360);
            self::assertEqualsWithDelta($expected, $rate, $margin, $type->value);
        }
    }

    public function testScaleIsAsLikelyAsTheToleranceWindowOfTheSliderRange(): void
    {
        $answer = self::answerOf(PuzzleType::Scale);
        $rate = self::rate($answer, static fn(): array => ['scale' => self::between(...self::SCALE_RANGE)]);
        [$expected, $margin] = self::bound(2 * $answer['tolerance'] / (self::SCALE_RANGE[1] - self::SCALE_RANGE[0]));
        self::assertEqualsWithDelta($expected, $rate, $margin);
    }

    public function testASliderIsPracticallyNeverHitBlindly(): void
    {
        $answer = self::answerOf(PuzzleType::Slider);
        $rate = self::rate($answer, static fn(): array => ['x' => self::between(0, 320 - 70), 'y' => self::between(0, 160)]);
        self::assertLessThan(0.01, $rate);
    }

    public function testOddIsAsLikelyAsItsToleranceDiscOnThePicture(): void
    {
        $answer = self::answerOf(PuzzleType::Odd);
        $rate = self::rate($answer, self::taps(360, 220)(1));
        [$expected, $margin] = self::bound(M_PI * $answer['tolerance'] ** 2 / (360 * 220));
        self::assertEqualsWithDelta($expected, $rate, $margin);
        self::assertLessThan(0.05, $rate);
    }

    public function testTapPuzzlesAreNeverHitBlindlyMoreThanThreePercent(): void
    {
        $sizes = [
            [PuzzleType::Pair, 360, 240, 2], [PuzzleType::Shadow, 360, 250, 2], [PuzzleType::Keypath, 360, 220, 2],
            [PuzzleType::Icons, 340, 210, 3], [PuzzleType::Swap, 360, 216, 2], [PuzzleType::Gobang, 240, 240, 2],
        ];
        foreach ($sizes as [$type, $width, $height, $taps]) {
            $rate = self::rate(self::answerOf($type), self::taps($width, $height)($taps));
            self::assertLessThan(0.03, $rate, $type->value);
        }
    }

    public function testAGuessOutsideTheAcceptedBoundsIsAlwaysAMiss(): void
    {
        $answer = self::answerOf(PuzzleType::Rotate);
        foreach ([['angle' => 1000], ['angle' => -721], ['angle' => 'x'], ['angle' => null], []] as $guess) {
            $solution = SolutionParser::parse(['id' => self::ID, 'type' => 'rotate'] + $guess);
            self::assertTrue($solution === null || !AnswerCheck::isCorrect($answer, $solution));
        }
    }
}
