<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

/**
 * Network prefix of an address for "same subnet" counters: /24 for IPv4 and /48 for IPv6
 * (IPv4-mapped IPv6 addresses are treated as IPv4). An address that cannot be parsed is returned
 * as it is, so a hostile value can still be counted but never collides with a real prefix.
 *
 * Output format is shared with the Node server (`203.0.113.0/24`, `2001:0db8:abcd::/48`) so both
 * can count against one store.
 */
final class IpPrefix
{
    private function __construct() {}

    public static function of(string $address): string
    {
        $ip = $address;
        if (preg_match('/^::ffff:(\d+\.\d+\.\d+\.\d+)$/iD', $address, $mapped) === 1) {
            $ip = $mapped[1];
        }

        if (self::isIpv4($ip)) {
            return implode('.', \array_slice(explode('.', $ip), 0, 3)) . '.0/24';
        }
        if (self::isIpv6($ip)) {
            return implode(':', \array_slice(self::expandIpv6($ip), 0, 3)) . '::/48';
        }

        return $ip;
    }

    private static function isIpv4(string $value): bool
    {
        return filter_var($value, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false;
    }

    /** IPv6 with an optional zone id (`fe80::1%eth0`), which `filter_var` rejects but Node accepts. */
    private static function isIpv6(string $value): bool
    {
        $zone = strpos($value, '%');
        if ($zone !== false) {
            if (preg_match('/^%[0-9a-zA-Z.:\-]+$/D', substr($value, $zone)) !== 1) {
                return false;
            }
            $value = substr($value, 0, $zone);
        }

        return str_contains($value, ':') && filter_var($value, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) !== false;
    }

    /**
     * Groups of a (valid) IPv6 text form, `::` filled with zero groups, each lower-cased and padded
     * to four digits (an embedded IPv4 tail stays one part, as in the Node implementation).
     *
     * @return list<string>
     */
    private static function expandIpv6(string $ip): array
    {
        $halves = explode('::', $ip);
        $head = $halves[0];
        $tail = $halves[1] ?? '';
        $headParts = $head === '' ? [] : explode(':', $head);
        $tailParts = $tail === '' ? [] : explode(':', $tail);
        $fill = str_contains($ip, '::') ? max(0, 8 - \count($headParts) - \count($tailParts)) : 0;
        $parts = [...$headParts, ...array_fill(0, $fill, '0'), ...$tailParts];

        return array_map(static fn(string $part): string => str_pad(strtolower($part), 4, '0', STR_PAD_LEFT), $parts);
    }
}
