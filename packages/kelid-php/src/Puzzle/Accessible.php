<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use TejaratShayan\Kelid\Random\RandomInterface;

/**
 * Opt-in non-visual text/spoken challenge for screen-reader and low-vision users. It relies on
 * proof of work, rate limiting and risk scoring rather than visual obfuscation.
 *
 * Always in English, whatever the widget's language: the prompt is also read aloud, and browsers
 * often have no voice for other languages (Persian is not read at all on most systems). Answers
 * typed with Persian or Arabic digits are still accepted (see {@see normalize()}).
 */
final class Accessible
{
    private const NUMBERS = [
        'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    ];

    private const WORDS = [
        'apple', 'river', 'cloud', 'stone', 'garden', 'bridge', 'forest', 'window', 'candle', 'harbor', 'meadow', 'lantern',
    ];

    private const ORDINALS = ['first', 'second', 'third', 'fourth'];

    /** The characters a JavaScript `\s` (and `String.prototype.trim`) treats as white space. */
    private const SPACE = '[\t\n\x{0b}\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]';

    private function __construct() {}

    /**
     * Normalises a user's answer: trims and collapses white space, lowercases, converts Persian
     * and Arabic digits to ASCII `0-9` and Arabic Kaf/Yeh (`ك`/`ي`) to the Persian letters (`ک`/`ی`).
     *
     * Lowercasing is Unicode-complete when ext-mbstring is loaded (exactly like JavaScript); without
     * it only ASCII letters are lowercased, which decides the same matches because every expected
     * answer is ASCII (English words and digits; the Kelvin sign, the one non-ASCII letter that
     * lowercases to ASCII, is mapped explicitly). Text that is not valid UTF-8 can never match and
     * yields an empty string.
     */
    public static function normalize(string $raw): string
    {
        $collapsed = preg_replace('/' . self::SPACE . '+/u', ' ', $raw);
        if ($collapsed === null) {
            return '';
        }
        $trimmed = preg_replace('/^ | \z/', '', $collapsed);
        if ($trimmed === null) {
            return '';
        }

        return strtr(self::lowercase($trimmed), [
            "\u{212A}" => 'k',
            '۰' => '0', '۱' => '1', '۲' => '2', '۳' => '3', '۴' => '4',
            '۵' => '5', '۶' => '6', '۷' => '7', '۸' => '8', '۹' => '9',
            '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4',
            '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
            'ك' => 'ک',
            'ي' => 'ی',
        ]);
    }

    private static function lowercase(string $text): string
    {
        return function_exists('mb_strtolower') ? mb_strtolower($text, 'UTF-8') : strtolower($text);
    }

    public static function generate(RandomInterface $random): AccessibleChallenge
    {
        $kind = $random->int(0, 2);

        if ($kind === 0) {
            $add = $random->int(0, 1) === 0;
            $a = $random->int(3, 12);
            $b = $add ? $random->int(1, 9) : $random->int(1, $a - 1);
            $result = $add ? $a + $b : $a - $b;
            $operator = $add ? 'plus' : 'minus';

            return new AccessibleChallenge(
                sprintf('What is %s %s %s? (Type the number)', self::NUMBERS[$a], $operator, self::NUMBERS[$b]),
                (string) $result,
            );
        }

        if ($kind === 1) {
            $words = self::sampleDistinct(self::WORDS, 4, $random);
            $index = $random->int(0, count($words) - 1);

            return new AccessibleChallenge(
                sprintf('Type the %s word: %s', self::ORDINALS[$index], implode(', ', $words)),
                self::normalize($words[$index]),
            );
        }

        $numbers = [];
        while (count($numbers) < 3) {
            $numbers[$random->int(11, 98)] = true;
        }
        $list = array_keys($numbers);
        $largest = $random->int(0, 1) === 0;
        $answer = $largest ? max($list) : min($list);

        return new AccessibleChallenge(
            sprintf('Type the %s number: %s', $largest ? 'largest' : 'smallest', implode(', ', $list)),
            (string) $answer,
        );
    }

    /**
     * @param list<string> $pool
     *
     * @return list<string>
     */
    private static function sampleDistinct(array $pool, int $count, RandomInterface $random): array
    {
        $picked = [];
        for ($i = 0; $i < $count && $pool !== []; ++$i) {
            $index = $random->int(0, count($pool) - 1);
            $picked[] = $pool[$index];
            array_splice($pool, $index, 1);
        }

        return $picked;
    }
}
