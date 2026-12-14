<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Tests\Support\PuzzleFixture;

/** The JavaScript number semantics Num must reproduce, against Node (tools/vectors-puzzles.mjs) and by hand. */
final class NumTest extends TestCase
{
    /**
     * @return iterable<string, array{float|int, float|int}>
     */
    public static function roundEdges(): iterable
    {
        yield '0.5' => [0.5, 1];
        yield '-0.5 ties toward +Infinity' => [-0.5, 0];
        yield '1.5' => [1.5, 2];
        yield '-1.5' => [-1.5, -1];
        yield '2.5' => [2.5, 3];
        yield '-2.5' => [-2.5, -2];
        yield 'just below a half (floor(x + 0.5) would give 1)' => [0.49999999999999994, 0];
        yield 'just above a negative half' => [-0.49999999999999994, 0];
        yield 'just above a half' => [0.5000000000000001, 1];
        yield 'just below a negative half' => [-0.5000000000000001, -1];
        yield '2^52 - 0.5' => [4503599627370495.5, 4503599627370496];
        yield 'large value is untouched' => [9007199254740991.0, 9007199254740991];
        yield 'integer input' => [7, 7];
    }

    #[DataProvider('roundEdges')]
    public function testRoundEqualsMathRound(float|int $input, float|int $expected): void
    {
        self::assertSame((int) $expected, Num::round($input));
    }

    public function testRoundMatchesNode(): void
    {
        foreach (self::num('round') as [$input, $expected]) {
            self::assertSame((int) $expected, Num::round($input), "Math.round($input)");
        }
    }

    public function testByteMatchesUint8ClampedArray(): void
    {
        foreach (self::num('byte') as [$input, $expected]) {
            self::assertSame($expected, Num::byte($input), "Uint8ClampedArray store of $input");
        }
        self::assertSame(0, Num::byte(NAN));
        self::assertSame(255, Num::byte(INF));
        self::assertSame(0, Num::byte(-INF));
    }

    public function testF32MatchesFround(): void
    {
        foreach (self::num('f32') as [$input, $expected]) {
            self::assertSame((float) $expected, Num::f32($input), "Math.fround($input)");
        }
        self::assertSame([0.5, 0.10000000149011612], Num::f32All([0.5, 0.1]));
    }

    public function testInt32AndUint32MatchTheBitOperators(): void
    {
        foreach (self::num('int32') as [$input, $signed, $unsigned]) {
            self::assertSame((int) $signed, Num::int32($input), "$input | 0");
            self::assertSame((int) $unsigned, Num::uint32($input), "$input >>> 0");
        }
        self::assertSame(0, Num::int32(NAN));
        self::assertSame(0, Num::int32(INF));
    }

    public function testImulMatchesMathImul(): void
    {
        foreach (self::num('imul') as [$a, $b, $expected]) {
            self::assertSame((int) $expected, Num::imul((int) $a, (int) $b), "Math.imul($a, $b)");
        }
    }

    public function testModAndSignMatchJavaScript(): void
    {
        foreach (self::num('mod') as [$a, $b, $expected]) {
            self::assertSame((float) $expected, Num::mod($a, $b), "$a % $b");
        }
        foreach (self::num('sign') as [$input, $expected]) {
            self::assertSame((int) $expected, Num::sign($input));
        }
        self::assertSame(-1.0, Num::mod(-7, 3), 'sign of the dividend');
    }

    /**
     * @return list<list<float|int>>
     */
    private static function num(string $name): array
    {
        /** @var array<string, list<list<float|int>>> $num */
        $num = PuzzleFixture::all()['num'];

        return $num[$name];
    }
}
