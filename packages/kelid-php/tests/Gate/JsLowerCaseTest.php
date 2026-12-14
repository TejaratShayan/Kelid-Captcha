<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Gate;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Support\JsLowerCase;

final class JsLowerCaseTest extends TestCase
{
    /** Expected values are the output of `String.prototype.toLowerCase` in Node. */
    #[DataProvider('cases')]
    public function testMatchesJavaScript(string $input, string $expected): void
    {
        self::assertSame($expected, JsLowerCase::of($input));
    }

    /** @return iterable<string, array{string, string}> */
    public static function cases(): iterable
    {
        yield 'final sigma' => ["\u{03A3}\u{0391}\u{03A3}", "\u{03C3}\u{03B1}\u{03C2}"];
        yield 'final sigma before a space' => ["\u{039F}\u{0394}\u{039F}\u{03A3} \u{039A}\u{0391}\u{0399}", "\u{03BF}\u{03B4}\u{03BF}\u{03C2} \u{03BA}\u{03B1}\u{03B9}"];
        yield 'lone sigma' => ["\u{03A3}", "\u{03C3}"];
        yield 'sigma before a full stop' => ["\u{0391}\u{03A3}.", "\u{03B1}\u{03C2}."];
        yield 'mark then letter' => ["\u{0391}\u{03A3}\u{0301}\u{0392}", "\u{03B1}\u{03C3}\u{0301}\u{03B2}"];
        yield 'mark at the end' => ["\u{0391}\u{03A3}\u{0301}", "\u{03B1}\u{03C2}\u{0301}"];
        yield 'apostrophe inside a word' => ["\u{0391}\u{03A3}\u{2019}\u{0392}", "\u{03B1}\u{03C3}\u{2019}\u{03B2}"];
        yield 'digit after' => ["\u{0391}\u{03A3}1", "\u{03B1}\u{03C2}1"];
        yield 'digit before' => ["1\u{03A3}", "1\u{03C3}"];
        yield 'word start' => ["\u{03A3}\u{0391}", "\u{03C3}\u{03B1}"];
        yield 'ascii' => ['ACCOUNT@EXAMPLE.COM', 'account@example.com'];
        yield 'dotted capital I' => ["\u{0130}", "i\u{0307}"];
    }
}
