<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Support;

/**
 * `String.prototype.toLowerCase` as JavaScript defines it. `mb_strtolower` applies the full
 * Unicode lower-case mapping but, before PHP 8.4, not the context-dependent Final_Sigma rule
 * (a capital sigma at the end of a word becomes `ς`, elsewhere `σ`), so `ΣΑΣ` would be `σασ`
 * in PHP and `σας` in Node. Lower-cased text feeds risk and clearance keys that both servers
 * must derive identically, so the sigma is resolved here and the rest is left to mbstring.
 */
final class JsLowerCase
{
    private const CAPITAL_SIGMA = "\u{03A3}";

    /** Cased letters (Unicode `Cased`: Lu, Ll, Lt plus the Other_Lowercase/Uppercase letters). */
    private const CASED = '/^[\p{Lu}\p{Ll}\p{Lt}\x{00AA}\x{00BA}\x{02B0}-\x{02B8}\x{02C0}\x{02C1}\x{02E0}-\x{02E4}\x{0345}\x{037A}\x{1D2C}-\x{1D6A}\x{1D78}\x{1D9B}-\x{1DBF}\x{2071}\x{207F}\x{2090}-\x{209C}\x{2160}-\x{217F}\x{24B6}-\x{24E9}\x{2C7C}\x{2C7D}\x{A69C}\x{A69D}\x{A770}\x{A7F8}\x{A7F9}\x{AB5C}-\x{AB5F}]$/u';

    /** Case-ignorable characters (Mn, Me, Cf, Lm, Sk and the word-internal punctuation). */
    private const CASE_IGNORABLE = '/^[\p{Mn}\p{Me}\p{Cf}\p{Lm}\p{Sk}\x{0027}\x{002E}\x{003A}\x{00B7}\x{0387}\x{055F}\x{05F4}\x{2018}\x{2019}\x{2024}\x{2027}\x{FE13}\x{FE52}\x{FE55}\x{FF07}\x{FF0E}\x{FF1A}]$/u';

    private function __construct() {}

    public static function of(string $text): string
    {
        if (!str_contains($text, self::CAPITAL_SIGMA)) {
            return mb_strtolower($text, 'UTF-8');
        }

        $chars = mb_str_split($text, 1, 'UTF-8');
        foreach ($chars as $i => $char) {
            if ($char === self::CAPITAL_SIGMA) {
                // Resolved before mb_strtolower, which leaves both σ and ς as they are, so the
                // result does not depend on whether this PHP version applies the rule itself.
                $chars[$i] = self::isFinal($chars, $i) ? "\u{03C2}" : "\u{03C3}";
            }
        }

        return mb_strtolower(implode('', $chars), 'UTF-8');
    }

    /**
     * Final_Sigma: a cased letter comes before (skipping case-ignorable characters) and no cased
     * letter comes after (skipping case-ignorable characters).
     *
     * @param list<string> $chars
     */
    private static function isFinal(array $chars, int $at): bool
    {
        return self::casedBeside($chars, $at, -1) && !self::casedBeside($chars, $at, 1);
    }

    /** @param list<string> $chars */
    private static function casedBeside(array $chars, int $at, int $step): bool
    {
        for ($i = $at + $step; $i >= 0 && $i < count($chars); $i += $step) {
            if (preg_match(self::CASED, $chars[$i]) === 1) {
                return true;
            }
            if (preg_match(self::CASE_IGNORABLE, $chars[$i]) !== 1) {
                return false;
            }
        }

        return false;
    }
}
