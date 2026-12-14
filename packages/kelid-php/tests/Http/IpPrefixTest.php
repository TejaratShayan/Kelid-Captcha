<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Http;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Http\IpPrefix;

final class IpPrefixTest extends TestCase
{
    /**
     * @return iterable<string, array{string, string}>
     */
    public static function cases(): iterable
    {
        yield 'ipv4' => ['203.0.113.77', '203.0.113.0/24'];
        yield 'ipv4 mapped' => ['::ffff:203.0.113.77', '203.0.113.0/24'];
        yield 'ipv4 mapped upper case' => ['::FFFF:1.2.3.4', '1.2.3.0/24'];
        yield 'ipv6 compressed' => ['2001:db8:abcd:12::1', '2001:0db8:abcd::/48'];
        yield 'ipv6 upper case' => ['2001:DB8:ABCD:12::1', '2001:0db8:abcd::/48'];
        yield 'ipv6 loopback' => ['::1', '0000:0000:0000::/48'];
        yield 'ipv6 unspecified' => ['::', '0000:0000:0000::/48'];
        yield 'ipv6 trailing compression' => ['1::', '0001:0000:0000::/48'];
        yield 'ipv6 full form' => ['2001:0db8:0000:0000:0000:ff00:0042:8329', '2001:0db8:0000::/48'];
        yield 'ipv6 zone id' => ['fe80::1%eth0', 'fe80:0000:0000::/48'];
        yield 'ipv6 embedded ipv4' => ['64:ff9b::1.2.3.4', '0064:ff9b:0000::/48'];
        yield 'mapped hex form is plain ipv6' => ['::ffff:0102:0304', '0000:0000:0000::/48'];
        yield 'garbage' => ['not-an-ip', 'not-an-ip'];
        yield 'empty' => ['', ''];
        yield 'leading space' => [' 1.2.3.4', ' 1.2.3.4'];
        yield 'trailing newline' => ["1.2.3.4\n", "1.2.3.4\n"];
        yield 'leading zero octet' => ['01.2.3.4', '01.2.3.4'];
        yield 'too few octets' => ['1.2.3', '1.2.3'];
        yield 'octet out of range' => ['256.1.1.1', '256.1.1.1'];
        yield 'mapped invalid ipv4 loses the prefix only' => ['::ffff:999.1.1.1', '999.1.1.1'];
        yield 'ipv4 with zone' => ['1.2.3.4%eth0', '1.2.3.4%eth0'];
        yield 'too many groups' => ['1:2:3:4:5:6:7:8:9', '1:2:3:4:5:6:7:8:9'];
        yield 'triple colon' => [':::', ':::'];
        yield 'bracketed' => ['[::1]', '[::1]'];
        yield 'full-width digits' => ['０.０.０.０', '０.０.０.０'];
        yield 'cidr suffix' => ['1.2.3.4/24', '1.2.3.4/24'];
    }

    #[DataProvider('cases')]
    public function testPrefix(string $input, string $expected): void
    {
        self::assertSame($expected, IpPrefix::of($input));
    }

    public function testSameSubnetSharesPrefix(): void
    {
        self::assertSame(IpPrefix::of('198.51.100.1'), IpPrefix::of('198.51.100.254'));
        self::assertNotSame(IpPrefix::of('198.51.100.1'), IpPrefix::of('198.51.101.1'));
        self::assertSame(IpPrefix::of('2001:db8:1:1::1'), IpPrefix::of('2001:db8:1:ffff::9'));
    }
}
