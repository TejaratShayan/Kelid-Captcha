<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

use TejaratShayan\Kelid\Motion\TraceSample;
use TejaratShayan\Kelid\Puzzle\Point;

/**
 * Validates the untrusted body of a solution (trust boundary). Returns null for anything that does
 * not have the documented shape and bounds, so the work done on hostile input is bounded: at most
 * {@see MAX_TRACE_SAMPLES} trace samples and {@see MAX_TAPS} taps are ever looked at.
 */
final class SolutionParser
{
    /** Most samples of one interaction trace. */
    public const MAX_TRACE_SAMPLES = 400;

    /** Most taps of one answer. */
    public const MAX_TAPS = 6;

    /** Smallest and largest edge (CSS pixels) of the checkbox the browser may report. */
    public const BOX_MIN = 8;
    public const BOX_MAX = 600;

    private const ID_PATTERN = '/^[0-9a-f]{32}\z/';

    private function __construct() {}

    /** @param mixed $raw the decoded JSON body (associative arrays for objects) */
    public static function parse(mixed $raw): ?Solution
    {
        if (!is_array($raw) || ($raw !== [] && array_is_list($raw))) {
            return null;
        }
        $id = $raw['id'] ?? null;
        if (!is_string($id) || preg_match(self::ID_PATTERN, $id) !== 1) {
            return null;
        }
        // `powNumber ?? 0`: absent and null both mean 0.
        $powNumber = self::integer($raw['powNumber'] ?? 0);
        if ($powNumber === null || $powNumber < 0) {
            return null;
        }
        $x = self::coordinate($raw, 'x');
        $y = self::coordinate($raw, 'y');
        if ($x === false || $y === false) {
            return null;
        }
        $angle = null;
        if (array_key_exists('angle', $raw)) {
            $value = self::finite($raw['angle']);
            if ($value === null || abs($value) > 720) {
                return null;
            }
            $angle = $value;
        }
        $scale = null;
        if (array_key_exists('scale', $raw)) {
            $value = self::finite($raw['scale']);
            if ($value === null || $value < 0.2 || $value > 3) {
                return null;
            }
            $scale = $value;
        }
        $type = null;
        if (array_key_exists('type', $raw)) {
            $value = $raw['type'];
            if (!is_string($value) || ($value !== 'checkbox' && PuzzleType::tryFrom($value) === null)) {
                return null;
            }
            $type = $value;
        }
        $input = null;
        if (array_key_exists('input', $raw)) {
            $value = $raw['input'];
            if ($value !== 'pointer' && $value !== 'keyboard' && $value !== 'touch') {
                return null;
            }
            $input = $value;
        }
        $taps = null;
        if (array_key_exists('taps', $raw)) {
            $list = $raw['taps'];
            if (!is_array($list) || !array_is_list($list) || count($list) > self::MAX_TAPS) {
                return null;
            }
            $taps = [];
            foreach ($list as $tap) {
                $point = self::point($tap);
                if ($point === null) {
                    return null;
                }
                $taps[] = $point;
            }
        }
        $trace = null;
        if (array_key_exists('trace', $raw)) {
            $list = $raw['trace'];
            if (!is_array($list) || !array_is_list($list) || count($list) > self::MAX_TRACE_SAMPLES) {
                return null;
            }
            $trace = [];
            foreach ($list as $sample) {
                if (!is_array($sample)) {
                    return null;
                }
                $t = self::integer($sample['t'] ?? null);
                $point = self::point($sample);
                if ($t === null || $t < 0 || $t > 3_600_000 || $point === null) {
                    return null;
                }
                $trace[] = new TraceSample($t, $point->x, $point->y);
            }
        }
        $click = null;
        if (array_key_exists('click', $raw)) {
            $c = $raw['click'];
            $point = is_array($c) && !array_is_list($c) ? self::point($c) : null;
            if ($point === null) {
                return null;
            }
            $click = ['x' => $point->x, 'y' => $point->y];
        }
        $box = null;
        if (array_key_exists('box', $raw)) {
            $b = $raw['box'];
            if (!is_array($b) || array_is_list($b)) {
                return null;
            }
            $width = self::finite($b['width'] ?? null);
            $height = self::finite($b['height'] ?? null);
            if (
                $width === null || $height === null
                || $width < self::BOX_MIN || $width > self::BOX_MAX
                || $height < self::BOX_MIN || $height > self::BOX_MAX
            ) {
                return null;
            }
            $box = ['width' => $width, 'height' => $height];
        }
        $elapsedMs = null;
        if (array_key_exists('elapsedMs', $raw)) {
            $value = self::finite($raw['elapsedMs']);
            if ($value === null || $value < 0 || $value > 3_600_000) {
                return null;
            }
            $elapsedMs = $value;
        }
        $text = null;
        if (array_key_exists('text', $raw)) {
            $value = $raw['text'];
            if (!is_string($value) || self::utf16Length($value) > 128) {
                return null;
            }
            $text = $value;
        }

        return new Solution(
            id: $id,
            powNumber: $powNumber,
            type: $type,
            x: $x,
            y: $y,
            angle: $angle,
            scale: $scale,
            taps: $taps,
            text: $text,
            input: $input,
            trace: $trace,
            click: $click,
            box: $box,
            elapsedMs: $elapsedMs,
        );
    }

    /** A finite JSON number as a float (booleans, strings and null are not numbers). */
    private static function finite(mixed $value): ?float
    {
        if (is_int($value)) {
            return (float) $value;
        }
        if (is_float($value) && is_finite($value)) {
            return $value;
        }

        return null;
    }

    /** `Number.isInteger`: an integral JSON number (`5` and `5.0`), clamped to 2^53 so it fits an int. */
    private static function integer(mixed $value): ?int
    {
        if (is_int($value)) {
            return $value;
        }
        if (is_float($value) && is_finite($value) && floor($value) === $value) {
            return (int) max(-9007199254740992.0, min(9007199254740992.0, $value));
        }

        return null;
    }

    /**
     * Optional coordinate of an object: null when absent, false when present but not a number in
     * [-1000, 4000].
     *
     * @param array<array-key, mixed> $source
     */
    private static function coordinate(array $source, string $key): float|false|null
    {
        if (!array_key_exists($key, $source)) {
            return null;
        }
        $value = self::finite($source[$key]);

        return $value !== null && $value >= -1000 && $value <= 4000 ? $value : false;
    }

    /** A required `{x, y}` pair of coordinates, or null. */
    private static function point(mixed $value): ?Point
    {
        if (!is_array($value)) {
            return null;
        }
        $x = self::coordinate($value, 'x');
        $y = self::coordinate($value, 'y');

        return is_float($x) && is_float($y) ? new Point($x, $y) : null;
    }

    /** `String.prototype.length` (UTF-16 code units), which is what the reference limits. */
    private static function utf16Length(string $value): int
    {
        // A UTF-16 unit takes at most 3 bytes of UTF-8 (a 4-byte code point is 2 units): anything
        // longer than 3 * 128 bytes is over the limit, without scanning a hostile megabyte string.
        if (strlen($value) > 3 * 128) {
            return strlen($value);
        }
        $points = preg_match_all('/./su', $value);
        if ($points === false) {
            return strlen($value); // invalid UTF-8: bytes are an upper bound
        }
        $astral = preg_match_all('/[\x{10000}-\x{10FFFF}]/u', $value);

        return $points + ($astral === false ? 0 : $astral);
    }
}
