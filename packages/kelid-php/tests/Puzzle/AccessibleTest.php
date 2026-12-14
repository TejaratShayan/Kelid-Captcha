<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Puzzle\Accessible;
use TejaratShayan\Kelid\Random\RandomInterface;

final class AccessibleTest extends TestCase
{
    /** @return iterable<string, array{string, string}> */
    public static function normalisations(): iterable
    {
        yield 'trim and lowercase' => ['  Hello   World  ', 'hello world'];
        yield 'persian digits' => ['۰۱۲۳۴۵۶۷۸۹', '0123456789'];
        yield 'arabic digits' => ['٠١٢٣٤٥٦٧٨٩', '0123456789'];
        yield 'mixed digits' => ['a۱b٢c3', 'a1b2c3'];
        yield 'kaf and yeh' => ['كيك', 'کیک'];
        yield 'already persian' => ['کی', 'کی'];
        yield 'tabs newlines nbsp' => ["\t\n a \u{a0}\u{2003}b\u{3000}", 'a b'];
        yield 'byte order mark is white space' => ["\u{feff}x\u{feff}", 'x'];
        yield 'next line is not white space' => ["\u{85}x", "\u{85}x"];
        yield 'empty' => ['', ''];
        yield 'only spaces' => ['   ', ''];
        yield 'kelvin sign' => ["\u{212A}", 'k'];
        yield 'invalid utf-8 never matches' => ["\xff\xfe", ''];
    }

    #[DataProvider('normalisations')]
    public function testNormalize(string $raw, string $expected): void
    {
        self::assertSame($expected, Accessible::normalize($raw));
    }

    /** Draws from a fixed script of values (each clamped into the asked range). */
    private static function scripted(int ...$values): RandomInterface
    {
        return new class (array_values($values)) implements RandomInterface {
            private int $position = 0;

            /** @param list<int> $values */
            public function __construct(private readonly array $values) {}

            public function bytes(int $length): string
            {
                return str_repeat("\0", $length);
            }

            public function int(int $min, int $max): int
            {
                $value = $this->values[$this->position++ % count($this->values)];

                return max($min, min($max, $value));
            }
        };
    }

    public function testArithmeticPrompt(): void
    {
        // kind 0, add, a = 7, b = 5
        $challenge = Accessible::generate(self::scripted(0, 0, 7, 5));
        self::assertSame('What is seven plus five? (Type the number)', $challenge->prompt);
        self::assertSame('12', $challenge->expected);
        // kind 0, subtract, a = 9, b = 4
        $challenge = Accessible::generate(self::scripted(0, 1, 9, 4));
        self::assertSame('What is nine minus four? (Type the number)', $challenge->prompt);
        self::assertSame('5', $challenge->expected);
    }

    public function testWordPrompt(): void
    {
        // kind 1; the picks 0,0,0,0 take the first of the shrinking pool; ordinal index 2
        $challenge = Accessible::generate(self::scripted(1, 0, 0, 0, 0, 2));
        self::assertSame('Type the third word: apple, river, cloud, stone', $challenge->prompt);
        self::assertSame('cloud', $challenge->expected);
    }

    public function testNumberPrompt(): void
    {
        // kind 2; the numbers 20, 20 (a duplicate is drawn again), 50, 30; largest
        $challenge = Accessible::generate(self::scripted(2, 20, 20, 50, 30, 0));
        self::assertSame('Type the largest number: 20, 50, 30', $challenge->prompt);
        self::assertSame('50', $challenge->expected);
        $challenge = Accessible::generate(self::scripted(2, 20, 50, 30, 1));
        self::assertSame('Type the smallest number: 20, 50, 30', $challenge->prompt);
        self::assertSame('20', $challenge->expected);
    }

    public function testEveryGeneratedChallengeIsSolvableAndNormalised(): void
    {
        $random = new class implements RandomInterface {
            private int $state = 1;

            public function bytes(int $length): string
            {
                return str_repeat("\0", $length);
            }

            public function int(int $min, int $max): int
            {
                $this->state = ($this->state * 1103515245 + 12345) & 0x7FFFFFFF;

                return $min + intdiv($this->state >> 8, 1) % ($max - $min + 1);
            }
        };
        for ($i = 0; $i < 500; ++$i) {
            $challenge = Accessible::generate($random);
            self::assertNotSame('', $challenge->expected);
            self::assertSame(Accessible::normalize($challenge->expected), $challenge->expected);
            self::assertMatchesRegularExpression('/^(What is |Type the )/', $challenge->prompt);
            if (str_starts_with($challenge->prompt, 'What is')) {
                self::assertGreaterThanOrEqual(0, (int) $challenge->expected);
                self::assertLessThanOrEqual(21, (int) $challenge->expected);
            }
        }
    }
}
