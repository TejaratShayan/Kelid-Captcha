<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Http;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Http\SignalsParser;
use TejaratShayan\Kelid\Risk\ClientSignals;

final class SignalsParserTest extends TestCase
{
    public function testNothingUsableIsNull(): void
    {
        foreach ([null, 'not-an-object', 5, true, [], [1, 2], ['deviceId' => 12345, 'fillTimeMs' => -50, 'webdriver' => 'yes', 'jsOk' => 1], ['unknown' => 1], ['deviceId' => '']] as $raw) {
            self::assertNull(SignalsParser::parse($raw), json_encode($raw) ?: 'raw');
        }
    }

    public function testAnOversizedDeviceIdIsDroppedButTheRestKept(): void
    {
        $parsed = SignalsParser::parse(['deviceId' => str_repeat('a', 129), 'jsOk' => true]);
        self::assertEquals(new ClientSignals(jsOk: true), $parsed);
        self::assertEquals(new ClientSignals(deviceId: str_repeat('a', 128)), SignalsParser::parse(['deviceId' => str_repeat('a', 128)]));
        // The limit is in UTF-16 units, like String.length.
        self::assertNull(SignalsParser::parse(['deviceId' => str_repeat("\u{1F600}", 65)]));
        self::assertNotNull(SignalsParser::parse(['deviceId' => str_repeat("\u{1F600}", 64)]));
    }

    public function testAWellFormedPayloadIsAccepted(): void
    {
        self::assertEquals(
            new ClientSignals('dev-1', 1200, false, null, null, null, true),
            SignalsParser::parse(['deviceId' => 'dev-1', 'fillTimeMs' => 1200, 'webdriver' => false, 'jsOk' => true]),
        );
        self::assertEquals(
            new ClientSignals(untrusted: true, tampered: false, hidden: true),
            SignalsParser::parse(['untrusted' => true, 'tampered' => false, 'hidden' => true]),
        );
    }

    public function testFillTimeBounds(): void
    {
        self::assertEquals(new ClientSignals(fillTimeMs: 86_400_000), SignalsParser::parse(['fillTimeMs' => 86_400_000]));
        self::assertNull(SignalsParser::parse(['fillTimeMs' => 86_400_001]));
        self::assertEquals(new ClientSignals(fillTimeMs: 0), SignalsParser::parse(['fillTimeMs' => 0]));
        self::assertEquals(new ClientSignals(fillTimeMs: 12.5), SignalsParser::parse(['fillTimeMs' => 12.5]));
        self::assertNull(SignalsParser::parse(['fillTimeMs' => NAN]));
        self::assertNull(SignalsParser::parse(['fillTimeMs' => INF]));
        self::assertNull(SignalsParser::parse(['fillTimeMs' => '5']));
    }
}
