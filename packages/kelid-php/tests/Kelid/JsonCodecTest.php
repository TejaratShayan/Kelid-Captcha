<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use JsonException;
use JsonSerializable;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use stdClass;
use TejaratShayan\Kelid\Challenge\JsonCodec;

/** The encoder must print what `JSON.stringify` prints: the answer is signed over it. */
final class JsonCodecTest extends TestCase
{
    /** @return iterable<string, array{float, string}> */
    public static function numbers(): iterable
    {
        yield 'zero' => [0.0, '0'];
        yield 'negative zero' => [-0.0, '0'];
        yield 'integral float' => [5.0, '5'];
        yield 'negative integral float' => [-180.0, '-180'];
        yield 'fraction' => [1.5, '1.5'];
        yield 'tolerance' => [0.11, '0.11'];
        yield 'scale answer' => [1.3, '1.3'];
        yield '0.1 + 0.2' => [0.1 + 0.2, '0.30000000000000004'];
        yield '1/3' => [1 / 3, '0.3333333333333333'];
        yield '2/3' => [2 / 3, '0.6666666666666666'];
        yield '1e20' => [1e20, '100000000000000000000'];
        yield '1e21' => [1e21, '1e+21'];
        yield '1.5e21' => [1.5e21, '1.5e+21'];
        yield '123456789012345680000' => [1.2345678901234568e20, '123456789012345680000'];
        yield '1e-6' => [1e-6, '0.000001'];
        yield '1e-7' => [1e-7, '1e-7'];
        yield '1.5e-7' => [1.5e-7, '1.5e-7'];
        yield '0.000001234' => [0.000001234, '0.000001234'];
        yield 'negative exponent' => [-2.5e-10, '-2.5e-10'];
        yield 'smallest subnormal' => [5e-324, '5e-324'];
        yield 'largest double' => [1.7976931348623157e308, '1.7976931348623157e+308'];
        yield 'smallest normal' => [2.2250738585072014e-308, '2.2250738585072014e-308'];
        yield '2^53' => [9007199254740992.0, '9007199254740992'];
        yield '2^53 + 2' => [9007199254740994.0, '9007199254740994'];
        yield 'max safe + 1 from float' => [9007199254740993.0, '9007199254740992'];
        yield '100.25' => [100.25, '100.25'];
        yield 'pi' => [M_PI, '3.141592653589793'];
        yield 'epsilon' => [2.220446049250313e-16, '2.220446049250313e-16'];
        yield 'NaN' => [NAN, 'null'];
        yield 'Infinity' => [INF, 'null'];
        yield '-Infinity' => [-INF, 'null'];
    }

    #[DataProvider('numbers')]
    public function testNumberFormattingIsThatOfJavaScript(float $value, string $expected): void
    {
        self::assertSame($expected, JsonCodec::number($value));
        self::assertSame($expected, JsonCodec::encode($value));
    }

    public function testIntegersAndScalars(): void
    {
        self::assertSame('0', JsonCodec::encode(0));
        self::assertSame('-7', JsonCodec::encode(-7));
        self::assertSame('1700000000000', JsonCodec::encode(1_700_000_000_000));
        self::assertSame('null', JsonCodec::encode(null));
        self::assertSame('true', JsonCodec::encode(true));
        self::assertSame('false', JsonCodec::encode(false));
    }

    /** @return iterable<string, array{string, string}> */
    public static function strings(): iterable
    {
        yield 'plain' => ['abc', '"abc"'];
        yield 'empty' => ['', '""'];
        yield 'slash stays' => ['a/b', '"a/b"'];
        yield 'quote and backslash' => ["a\"b\\c", '"a\\"b\\\\c"'];
        yield 'named controls' => ["\x08\x0c\n\r\t", '"\\b\\f\\n\\r\\t"'];
        yield 'other controls are lower-case u escapes' => ["\x01\x1f", '"\\u0001\\u001f"'];
        yield 'DEL is raw' => ["\x7f", "\"\x7f\""];
        yield 'latin' => ['é', '"é"'];
        yield 'persian' => ['سلام', '"سلام"'];
        yield 'cjk' => ['日本', '"日本"'];
        yield 'emoji' => ["\u{1F600}", "\"\u{1F600}\""];
        yield 'U+2028 and U+2029 are raw' => ["\u{2028}\u{2029}", "\"\u{2028}\u{2029}\""];
        yield 'angle brackets and ampersand' => ["<a href='x'>&</a>", "\"<a href='x'>&</a>\""];
    }

    #[DataProvider('strings')]
    public function testStringFormattingIsThatOfJavaScript(string $value, string $expected): void
    {
        self::assertSame($expected, JsonCodec::encode($value));
    }

    public function testKeyOrderIsPreservedAndListsStayLists(): void
    {
        self::assertSame(
            '{"kind":"slider","x":180,"y":60.5,"size":70,"start":{"x":6,"y":166},"tolerance":6}',
            JsonCodec::encode(['kind' => 'slider', 'x' => 180, 'y' => 60.5, 'size' => 70, 'start' => ['x' => 6, 'y' => 166.0], 'tolerance' => 6]),
        );
        self::assertSame('{"z":1,"a":2}', JsonCodec::encode(['z' => 1, 'a' => 2]));
        self::assertSame('[1,[2,3],{"a":[]}]', JsonCodec::encode([1, [2, 3], ['a' => []]]));
        self::assertSame('[]', JsonCodec::encode([]));
        self::assertSame('{"1":"a","2":"b"}', JsonCodec::encode([1 => 'a', 2 => 'b']));
    }

    public function testJsonSerializableValuesAreEncoded(): void
    {
        $value = new class implements JsonSerializable {
            public function jsonSerialize(): array
            {
                return ['a' => 1.0];
            }
        };
        self::assertSame('{"a":1}', JsonCodec::encode($value));
    }

    public function testUnsupportedValuesThrow(): void
    {
        $this->expectException(JsonException::class);
        JsonCodec::encode(new stdClass());
    }

    public function testADecodedRecordEncodesBackToTheSameBytes(): void
    {
        $text = '{"kind":"scale","targetScale":1.3,"tolerance":0.11,"list":[1e-7,1e+21,0.30000000000000004,5e-324,-0.5,100]}';
        $decoded = json_decode($text, true, 32, JSON_THROW_ON_ERROR);
        self::assertSame($text, JsonCodec::encode($decoded));
    }
}
