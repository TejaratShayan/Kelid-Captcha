<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Http;

/**
 * The client address of a request.
 *
 * `X-Forwarded-For` is ignored unless `$trustProxy` is true (a client can send any value in it).
 * With it, the right-most entry is used: the one your own proxy appended, the only one the client
 * could not have written. An entry that is not an IP address (garbage, a host name, an empty
 * entry) is never used as a key: the address of the connection is used instead. `ip:port` and
 * `[ipv6]:port` forms (added by some proxies) are accepted and reduced to the address.
 */
final class ClientIp
{
    private function __construct() {}

    /**
     * @param list<string>|string|null $forwardedFor the `X-Forwarded-For` header (one value, or its lines)
     * @param string|null $remoteAddr the address of the connection (`REMOTE_ADDR`)
     */
    public static function resolve(array|string|null $forwardedFor, ?string $remoteAddr, bool $trustProxy = false): string
    {
        if ($trustProxy && $forwardedFor !== null) {
            $joined = is_array($forwardedFor) ? implode(',', $forwardedFor) : $forwardedFor;
            $parts = explode(',', $joined);
            $last = self::address(trim(end($parts), " \t\r\n\f\v"));
            if ($last !== null) {
                return $last;
            }
        }

        return $remoteAddr !== null && $remoteAddr !== '' ? $remoteAddr : 'unknown';
    }

    /** The IP address in an `X-Forwarded-For` entry, or null when it is not one. */
    private static function address(string $entry): ?string
    {
        if ($entry === '') {
            return null;
        }
        if (preg_match('/^\[([0-9a-fA-F:.]+)\](?::\d{1,5})?$/D', $entry, $match) === 1) {
            $entry = $match[1];
        } elseif (preg_match('/^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/D', $entry, $match) === 1) {
            $entry = $match[1];
        }

        return filter_var($entry, FILTER_VALIDATE_IP) === false ? null : $entry;
    }
}
