<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\Solution;
use TejaratShayan\Kelid\Puzzle\AnswerCheck;
use TejaratShayan\Kelid\Puzzle\Point;

final class AnswerCheckTest extends TestCase
{
    /** @param list<array{float|int, float|int}>|null $taps */
    private static function solution(?float $x = null, ?float $y = null, ?float $angle = null, ?float $scale = null, ?array $taps = null, ?string $text = null): Solution
    {
        return new Solution(
            id: 'xxxxxxxx',
            x: $x,
            y: $y,
            angle: $angle,
            scale: $scale,
            taps: $taps === null ? null : array_map(static fn(array $t): Point => new Point($t[0], $t[1]), $taps),
            text: $text,
        );
    }

    public function testAngleDistance(): void
    {
        self::assertSame(0.0, AnswerCheck::angleDistance(0, 0));
        self::assertEqualsWithDelta(0.4, AnswerCheck::angleDistance(359.8, 0.2), 1e-9);
        self::assertSame(180.0, AnswerCheck::angleDistance(180, 0));
        self::assertSame(180.0, AnswerCheck::angleDistance(-90, 90));
        self::assertSame(20.0, AnswerCheck::angleDistance(-370, 10));
        self::assertNan(AnswerCheck::angleDistance(NAN, 1));
        self::assertNan(AnswerCheck::angleDistance(INF, 1));
    }

    public function testSlider(): void
    {
        $answer = ['kind' => 'slider', 'x' => 190.5, 'y' => 60, 'size' => 70, 'start' => ['x' => 6, 'y' => 206], 'tolerance' => 6];
        $check = static fn(?float $x, ?float $y): bool => AnswerCheck::isCorrect($answer, self::solution($x, $y));
        self::assertTrue($check(190.5, 60));
        self::assertTrue($check(196.5, 60));
        self::assertTrue($check(190.5, 54));
        self::assertFalse($check(196.5, 66));
        self::assertFalse($check(197.5, 60));
        self::assertFalse($check(0, 0));
        self::assertFalse($check(NAN, 60));
        self::assertFalse($check(INF, 60));
        // A stale client sends only x.
        self::assertFalse($check(190.5, null));
        self::assertFalse($check(null, null));
    }

    public function testRotateAndRingWrapAround(): void
    {
        foreach (['rotate', 'ring'] as $kind) {
            $answer = ['kind' => $kind, 'shownAngle' => 100.5, 'tolerance' => 8];
            $check = static fn(?float $angle): bool => AnswerCheck::isCorrect($answer, self::solution(angle: $angle));
            $upright = 360 - 100.5;
            self::assertTrue($check($upright));
            self::assertTrue($check($upright + 360));
            self::assertTrue($check($upright - 360));
            self::assertTrue($check($upright + 8));
            self::assertFalse($check($upright + 9));
            self::assertFalse($check($upright + 180));
            self::assertFalse($check(0));
            self::assertFalse($check(NAN));
            self::assertFalse($check(null));
        }
    }

    public function testSwapAndGobangNeedTwoTapsInsideTheGrid(): void
    {
        $grid = ['columns' => 4, 'rows' => 3, 'tileWidth' => 70, 'tileHeight' => 66.5];
        $a = [80, 10];
        $b = [220, 150];
        $swap = ['kind' => 'swap', ...$grid, 'a' => ['col' => 1, 'row' => 0], 'b' => ['col' => 3, 'row' => 2]];
        $check = static fn(array $answer, ?array $taps): bool => AnswerCheck::isCorrect($answer, self::solution(taps: $taps));
        self::assertTrue($check($swap, [$a, $b]));
        self::assertTrue($check($swap, [$b, $a]));
        self::assertTrue($check($swap, [[110, 40], [250, 190]]));
        self::assertFalse($check($swap, [$a, $a]));
        self::assertFalse($check($swap, [$a]));
        self::assertFalse($check($swap, [$a, $b, $b]));
        self::assertFalse($check($swap, [$a, [-5, 10]]));
        self::assertFalse($check($swap, [$a, [9999, 10]]));
        self::assertFalse($check($swap, [$a, [280, 10]]));
        self::assertFalse($check($swap, [$a, [NAN, 10]]));
        self::assertFalse($check($swap, null));

        $gobang = ['kind' => 'gobang', ...$grid, 'from' => ['col' => 1, 'row' => 0], 'to' => ['col' => 3, 'row' => 2]];
        self::assertTrue($check($gobang, [$a, $b]));
        self::assertFalse($check($gobang, [$b, $a]));

        // A zero tile size is no division by zero: the taps are simply outside.
        self::assertFalse($check([...$swap, 'tileWidth' => 0], [[1, 1], [2, 2]]));
    }

    public function testPairAcceptsEitherOrderWithinTolerance(): void
    {
        $answer = ['kind' => 'pair', 'targets' => [['x' => 60, 'y' => 90], ['x' => 200, 'y' => 120]], 'tolerance' => 18];
        $check = static fn(?array $taps): bool => AnswerCheck::isCorrect($answer, self::solution(taps: $taps));
        self::assertTrue($check([[60, 90], [200, 120]]));
        self::assertTrue($check([[200, 120], [60, 90]]));
        self::assertTrue($check([[77, 90], [200, 120]]));
        self::assertFalse($check([[79, 90], [200, 120]]));
        self::assertFalse($check([[60, 90], [60, 90]]));
        self::assertFalse($check([[60, 90]]));
        self::assertFalse($check(null));
    }

    public function testShadowAndKeypathAreOrdered(): void
    {
        foreach (['shadow', 'keypath'] as $kind) {
            $answer = ['kind' => $kind, 'from' => ['x' => 50, 'y' => 60], 'to' => ['x' => 250, 'y' => 160], 'fromTolerance' => 18, 'toTolerance' => 26];
            $check = static fn(?array $taps): bool => AnswerCheck::isCorrect($answer, self::solution(taps: $taps));
            self::assertTrue($check([[50, 60], [250, 160]]));
            self::assertTrue($check([[68, 60], [250, 186]]));
            self::assertFalse($check([[250, 160], [50, 60]]));
            self::assertFalse($check([[69, 60], [250, 160]]));
            self::assertFalse($check([[50, 60], [277, 160]]));
            self::assertFalse($check([[50, 60], [250, 160], [250, 160]]));
        }
    }

    public function testIconsAreOrdered(): void
    {
        $targets = [['x' => 50, 'y' => 60], ['x' => 150, 'y' => 90], ['x' => 250, 'y' => 160]];
        $answer = ['kind' => 'icons', 'targets' => $targets, 'tolerance' => 20];
        $check = static fn(?array $taps): bool => AnswerCheck::isCorrect($answer, self::solution(taps: $taps));
        self::assertTrue($check([[50, 60], [150, 90], [250, 160]]));
        self::assertTrue($check([[50, 60], [170, 90], [250, 160]]));
        self::assertFalse($check([[50, 60], [171, 90], [250, 160]]));
        self::assertFalse($check([[250, 160], [150, 90], [50, 60]]));
        self::assertFalse($check([[50, 60], [150, 90]]));
        self::assertFalse($check([]));
        self::assertFalse($check(null));
    }

    public function testOddAndScale(): void
    {
        $odd = ['kind' => 'odd', 'target' => ['x' => 100, 'y' => 100], 'tolerance' => 22];
        self::assertTrue(AnswerCheck::isCorrect($odd, self::solution(taps: [[100, 122]])));
        self::assertFalse(AnswerCheck::isCorrect($odd, self::solution(taps: [[100, 123]])));
        self::assertFalse(AnswerCheck::isCorrect($odd, self::solution(taps: [[100, 100], [100, 100]])));

        $scale = ['kind' => 'scale', 'targetScale' => 1.35, 'tolerance' => 0.06];
        self::assertTrue(AnswerCheck::isCorrect($scale, self::solution(scale: 1.35)));
        self::assertTrue(AnswerCheck::isCorrect($scale, self::solution(scale: 1.3)));
        self::assertFalse(AnswerCheck::isCorrect($scale, self::solution(scale: 1.5)));
        self::assertFalse(AnswerCheck::isCorrect($scale, self::solution(scale: NAN)));
        self::assertFalse(AnswerCheck::isCorrect($scale, self::solution()));
    }

    public function testAccessibleNormalisesTheText(): void
    {
        $answer = ['kind' => 'accessible', 'expected' => '17'];
        foreach (['17', ' 17 ', '۱۷', '١٧', '1۷'] as $text) {
            self::assertTrue(AnswerCheck::isCorrect($answer, self::solution(text: $text)), $text);
        }
        self::assertFalse(AnswerCheck::isCorrect($answer, self::solution(text: '18')));
        self::assertFalse(AnswerCheck::isCorrect($answer, self::solution()));
    }
}
