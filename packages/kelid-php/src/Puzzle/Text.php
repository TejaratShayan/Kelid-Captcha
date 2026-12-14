<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use Closure;

/**
 * Text as glyph outlines: the fixed prompts of the `icons` puzzle are shaped (Persian) and laid
 * out as polygons that are rasterised into the picture. Nothing here is text in the output.
 */
final class Text
{
    /**
     * Arabic Presentation Forms of the letters the prompts use: [isolated, final, initial, medial].
     *
     * @var array<string, array{int, int, int|null, int|null}>
     */
    private const FORMS = [
        'ب' => [0xFE8F, 0xFE90, 0xFE91, 0xFE92],
        'ت' => [0xFE95, 0xFE96, 0xFE97, 0xFE98],
        'ر' => [0xFEAD, 0xFEAE, null, null],
        'س' => [0xFEB1, 0xFEB2, 0xFEB3, 0xFEB4],
        'ل' => [0xFEDD, 0xFEDE, 0xFEDF, 0xFEE0],
        'م' => [0xFEE1, 0xFEE2, 0xFEE3, 0xFEE4],
        'ن' => [0xFEE5, 0xFEE6, 0xFEE7, 0xFEE8],
        'ه' => [0xFEE9, 0xFEEA, 0xFEEB, 0xFEEC],
        'د' => [0xFEA9, 0xFEAA, null, null],
        'ی' => [0xFBFC, 0xFBFD, 0xFBFE, 0xFBFF],
        'ک' => [0xFB8E, 0xFB8F, 0xFB90, 0xFB91],
    ];

    private function __construct() {}

    /**
     * Minimal contextual shaping for the fixed prompt phrases: picks the presentation form of each
     * letter from its neighbours and returns the code points in VISUAL (left to right) order.
     * Letters outside the table (spaces, digits) pass through unshaped.
     *
     * @return list<int>
     */
    public static function shapePersian(string $text): array
    {
        $chars = self::characters($text);
        $joinsNext = static fn(?string $char): bool => $char !== null && isset(self::FORMS[$char]) && self::FORMS[$char][2] !== null;
        $isLetter = static fn(?string $char): bool => $char !== null && isset(self::FORMS[$char]);
        $logical = [];
        foreach ($chars as $index => $char) {
            $forms = self::FORMS[$char] ?? null;
            if ($forms === null) {
                $logical[] = self::codePoint($char);
                continue;
            }
            $prev = $joinsNext($chars[$index - 1] ?? null);
            $next = $isLetter($chars[$index + 1] ?? null) && $forms[2] !== null;
            $form = $prev && $next ? $forms[3] : ($prev ? $forms[1] : ($next ? $forms[2] : $forms[0]));
            $logical[] = $form ?? $forms[0];
        }

        return array_reverse($logical);
    }

    /**
     * Lays `$text` out as glyph outlines (visual left to right; Persian is pre-shaped by
     * {@see shapePersian()}) with its left edge at `$x` and its baseline at `$baseline`. `$warp`
     * displaces every point by a smooth random function so the line is not an exact copy of the
     * font outlines.
     *
     * @param Closure(float, float): Point $warp
     *
     * @return array{contours: list<list<Point>>, width: float}
     */
    public static function layout(
        PromptRegistry $registry,
        string $text,
        float|int $x,
        float|int $baseline,
        float|int $size,
        Closure $warp,
    ): array {
        $contours = [];
        $pen = $x;
        $rtl = preg_match('/[\x{0600}-\x{06FF}]/u', $text) === 1;
        $order = $rtl
            ? self::shapePersian($text)
            : array_map(self::codePoint(...), self::characters($text));
        foreach ($order as $codePoint) {
            $glyph = self::outline($registry, $codePoint, $size);
            foreach ($glyph['contours'] as $contour) {
                $moved = [];
                foreach ($contour as $p) {
                    $moved[] = $warp($pen + $p->x, $baseline + $p->y);
                }
                $contours[] = $moved;
            }
            $pen += $glyph['advance'];
        }

        return ['contours' => $contours, 'width' => (float) ($pen - $x)];
    }

    /**
     * Outline of a glyph at `$size`, relative to its origin. Unknown glyphs are blank.
     *
     * @return array{contours: list<list<Point>>, advance: float|int}
     */
    private static function outline(PromptRegistry $registry, int $codePoint, float|int $size): array
    {
        $glyph = $registry->glyph($codePoint);
        $contours = [];
        foreach ($glyph['c'] as $flat) {
            $points = [];
            for ($at = 0, $count = count($flat); $at < $count; $at += 2) {
                $points[] = new Point($flat[$at] * $size, $flat[$at + 1] * $size);
            }
            $contours[] = $points;
        }

        return ['contours' => $contours, 'advance' => $glyph['a'] * $size];
    }

    /** @return list<string> the characters (code points) of a UTF-8 string */
    private static function characters(string $text): array
    {
        $chars = preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY);

        return $chars === false ? [] : $chars;
    }

    /** Unicode code point of one UTF-8 encoded character. */
    private static function codePoint(string $char): int
    {
        /** @var array<int, int> $bytes */
        $bytes = unpack('C*', $char);
        $bytes = array_values($bytes);
        $first = $bytes[0];
        if ($first < 0x80) {
            return $first;
        }
        if ($first < 0xE0) {
            return (($first & 0x1F) << 6) | ($bytes[1] & 0x3F);
        }
        if ($first < 0xF0) {
            return (($first & 0x0F) << 12) | (($bytes[1] & 0x3F) << 6) | ($bytes[2] & 0x3F);
        }

        return (($first & 0x07) << 18) | (($bytes[1] & 0x3F) << 12) | (($bytes[2] & 0x3F) << 6) | ($bytes[3] & 0x3F);
    }
}
