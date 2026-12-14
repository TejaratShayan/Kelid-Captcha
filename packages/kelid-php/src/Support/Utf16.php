<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Support;

/**
 * Length and truncation in UTF-16 code units, which is what `String.prototype.length` and
 * `slice` count in the Node server. Limits on untrusted text (an action name, a device id, a
 * user agent) must mean the same thing on both servers, because the user agent is hashed into
 * checkbox challenges that either server may judge.
 */
final class Utf16
{
    private function __construct() {}

    /** `string.length`: code points outside the BMP count twice; invalid UTF-8 counts as `?`. */
    public static function length(string $value): int
    {
        if ($value === '') {
            return 0;
        }

        return intdiv(strlen(mb_convert_encoding(mb_scrub($value, 'UTF-8'), 'UTF-16LE', 'UTF-8')), 2);
    }

    /**
     * `string.slice(0, $units)`. A surrogate pair cut in half becomes U+FFFD, which is what a lone
     * surrogate turns into when JavaScript encodes the string as UTF-8 for hashing.
     */
    public static function truncate(string $value, int $units): string
    {
        $value = mb_scrub($value, 'UTF-8');
        if (strlen($value) <= $units) {
            return $value;
        }
        $out = '';
        $used = 0;
        foreach (mb_str_split($value, 1, 'UTF-8') as $char) {
            $width = strlen($char) === 4 ? 2 : 1;
            if ($used + $width > $units) {
                if ($width === 2 && $used < $units) {
                    $out .= "\u{FFFD}";
                }
                break;
            }
            $out .= $char;
            $used += $width;
        }

        return $out;
    }
}
