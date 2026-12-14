<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Http;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Http\ClientIp;

final class ClientIpTest extends TestCase
{
    public function testTheForwardedHeaderIsIgnoredUnlessTheProxyIsTrusted(): void
    {
        self::assertSame('10.0.0.1', ClientIp::resolve('6.6.6.6, 7.7.7.7', '10.0.0.1'));
        self::assertSame('10.0.0.1', ClientIp::resolve('6.6.6.6, 7.7.7.7', '10.0.0.1', false));
        self::assertSame('7.7.7.7', ClientIp::resolve('6.6.6.6, 7.7.7.7', '10.0.0.1', true));
    }

    public function testTheRightMostEntryWinsSoAClientCannotPickItsOwnAddress(): void
    {
        // The client wrote "1.1.1.1, 2.2.2.2"; the proxy appended the real peer.
        self::assertSame('203.0.113.9', ClientIp::resolve('1.1.1.1, 2.2.2.2, 203.0.113.9', '10.0.0.1', true));
        self::assertSame('7.7.7.7', ClientIp::resolve(' 7.7.7.7 ', '10.0.0.1', true));
    }

    public function testRepeatedHeaderLinesAreJoinedInOrder(): void
    {
        self::assertSame('3.3.3.3', ClientIp::resolve(['1.1.1.1', '2.2.2.2, 3.3.3.3'], '10.0.0.1', true));
        self::assertSame('2.2.2.2', ClientIp::resolve(['1.1.1.1', '2.2.2.2'], '10.0.0.1', true));
    }

    public function testIpv6AndPortFormsAreAcceptedAndReducedToTheAddress(): void
    {
        self::assertSame('2001:db8::1', ClientIp::resolve('2001:db8::1', '10.0.0.1', true));
        self::assertSame('2001:db8::1', ClientIp::resolve('[2001:db8::1]:443', '10.0.0.1', true));
        self::assertSame('2001:db8::1', ClientIp::resolve('[2001:db8::1]', '10.0.0.1', true));
        self::assertSame('203.0.113.9', ClientIp::resolve('203.0.113.9:51234', '10.0.0.1', true));
        self::assertSame('::ffff:203.0.113.9', ClientIp::resolve('::ffff:203.0.113.9', '10.0.0.1', true));
    }

    /** @return iterable<string, array{string}> */
    public static function garbage(): iterable
    {
        yield 'empty' => [''];
        yield 'blank' => ['   '];
        yield 'trailing comma' => ['1.1.1.1,'];
        yield 'host name' => ['evil.example.com'];
        yield 'script' => ['<script>alert(1)</script>'];
        yield 'too many octets' => ['1.2.3.4.5'];
        yield 'octet out of range' => ['999.1.1.1'];
        yield 'leading zero' => ['01.2.3.4'];
        yield 'bad ipv6' => ['2001:::1'];
        yield 'port only' => [':80'];
        yield 'unknown' => ['unknown'];
        yield 'null byte' => ["1.1.1.1\0"];
        yield 'long junk' => [str_repeat('9', 5000)];
        yield 'cidr' => ['10.0.0.0/8'];
        yield 'newline injection' => ["1.1.1.1\nX-Evil: 1"];
    }

    #[DataProvider('garbage')]
    public function testAnEntryThatIsNotAnAddressIsNeverUsedAsAKey(string $value): void
    {
        self::assertSame('10.0.0.1', ClientIp::resolve($value, '10.0.0.1', true));
        self::assertSame('10.0.0.1', ClientIp::resolve("6.6.6.6, {$value}", '10.0.0.1', true));
    }

    public function testWithoutAnyAddressItIsUnknown(): void
    {
        self::assertSame('unknown', ClientIp::resolve(null, null));
        self::assertSame('unknown', ClientIp::resolve(null, ''));
        self::assertSame('unknown', ClientIp::resolve('garbage', null, true));
        self::assertSame('10.0.0.1', ClientIp::resolve(null, '10.0.0.1', true));
    }
}
