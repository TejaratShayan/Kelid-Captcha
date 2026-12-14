<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Gate;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Support\Utf16;

final class Utf16Test extends TestCase
{
    public function testLengthCountsUtf16CodeUnits(): void
    {
        self::assertSame(0, Utf16::length(''));
        self::assertSame(5, Utf16::length('hello'));
        self::assertSame(4, Utf16::length('سلام'));
        self::assertSame(2, Utf16::length("\u{1F600}"));
        self::assertSame(130, Utf16::length(str_repeat("\u{1F600}", 65)));
        // Invalid UTF-8 counts as one replacement character per bad byte sequence.
        self::assertSame(1, Utf16::length("\xFF"));
    }

    public function testTruncateKeepsWholeCodePointsAndTurnsACutPairIntoAReplacementCharacter(): void
    {
        self::assertSame('abc', Utf16::truncate('abc', 512));
        self::assertSame('ab', Utf16::truncate('abcd', 2));
        self::assertSame("a\u{1F600}", Utf16::truncate("a\u{1F600}b", 3));
        // Cutting the pair in half leaves a lone surrogate, which hashes as U+FFFD.
        self::assertSame("a\u{FFFD}", Utf16::truncate("a\u{1F600}b", 2));
        self::assertSame(512, Utf16::length(Utf16::truncate(str_repeat('x', 600), 512)));
        self::assertSame(512, Utf16::length(Utf16::truncate(str_repeat("\u{1F600}", 600), 512)));
    }
}
