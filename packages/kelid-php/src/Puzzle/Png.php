<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use RuntimeException;

/**
 * Pure PHP PNG encoder (zlib only): a truecolour + alpha PNG for the small transparent puzzle
 * piece and an indexed PNG (6 x 7 x 6 colour cube, ordered dithering) for the opaque pictures.
 */
final class Png
{
    private const SIGNATURE = "\x89PNG\r\n\x1a\n";
    private const LEVELS_R = 6;
    private const LEVELS_G = 7;
    private const LEVELS_B = 6;
    private const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

    private function __construct() {}

    /** Truecolour + alpha PNG (used for the small transparent puzzle piece). */
    public static function encodeRgba(Raster $raster): string
    {
        $rowBytes = $raster->width * 4;
        $filtered = self::filterAdaptive($raster->data, $rowBytes, 4, $raster->height);

        return self::SIGNATURE
            . self::header($raster->width, $raster->height, 8, 6)
            . self::chunk('IDAT', self::deflate($filtered))
            . self::chunk('IEND', '');
    }

    /**
     * Snaps the (opaque) raster to the palette colours in place, with 4x4 ordered dithering so
     * smooth gradients keep their look and the file stays small. Idempotent on already snapped
     * pixels.
     */
    public static function snapToPalette(Raster $raster, bool $dither = true, int $phase = 0): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $data = &$raster->data;
        $stepR = 255 / (self::LEVELS_R - 1);
        $stepG = 255 / (self::LEVELS_G - 1);
        $stepB = 255 / (self::LEVELS_B - 1);
        for ($y = 0; $y < $height; ++$y) {
            for ($x = 0; $x < $width; ++$x) {
                $at = ($y * $width + $x) * 4;
                $bias = $dither
                    ? (self::BAYER[((($y & 3) * 4) + ($x & 3) + $phase) & 15] + 0.5) / 16
                    : 0.5;
                $data[$at] = self::snap($data[$at], self::LEVELS_R, $stepR, $bias);
                $data[$at + 1] = self::snap($data[$at + 1], self::LEVELS_G, $stepG, $bias);
                $data[$at + 2] = self::snap($data[$at + 2], self::LEVELS_B, $stepB, $bias);
            }
        }
    }

    /** Indexed-colour PNG of an opaque raster (palette cube; call {@see snapToPalette()} first). */
    public static function encodeIndexed(Raster $raster): string
    {
        $width = $raster->width;
        $data = $raster->data;
        $out = '';
        $maxR = self::LEVELS_R - 1;
        $maxG = self::LEVELS_G - 1;
        $maxB = self::LEVELS_B - 1;
        for ($y = 0; $y < $raster->height; ++$y) {
            $row = "\x00";
            for ($x = 0; $x < $width; ++$x) {
                $at = ($y * $width + $x) * 4;
                $row .= chr(
                    Num::round(($data[$at] / 255) * $maxR) * self::LEVELS_G * self::LEVELS_B
                    + Num::round(($data[$at + 1] / 255) * $maxG) * self::LEVELS_B
                    + Num::round(($data[$at + 2] / 255) * $maxB),
                );
            }
            $out .= $row;
        }

        return self::SIGNATURE
            . self::header($width, $raster->height, 8, 3)
            . self::chunk('PLTE', self::palette())
            . self::chunk('IDAT', self::deflate($out))
            . self::chunk('IEND', '');
    }

    public static function toDataUrl(string $png): string
    {
        return 'data:image/png;base64,' . base64_encode($png);
    }

    private static function snap(int $value, int $levels, float $step, float $bias): int
    {
        $index = min($levels - 1, max(0, (int) floor(($value + $bias * $step) / $step)));

        return Num::round($index * $step);
    }

    private static function palette(): string
    {
        $out = '';
        for ($r = 0; $r < self::LEVELS_R; ++$r) {
            for ($g = 0; $g < self::LEVELS_G; ++$g) {
                for ($b = 0; $b < self::LEVELS_B; ++$b) {
                    $out .= chr(Num::round(($r * 255) / (self::LEVELS_R - 1)))
                        . chr(Num::round(($g * 255) / (self::LEVELS_G - 1)))
                        . chr(Num::round(($b * 255) / (self::LEVELS_B - 1)));
                }
            }
        }

        return $out;
    }

    private static function deflate(string $data): string
    {
        $compressed = gzcompress($data, 6);
        if ($compressed === false) {
            throw new RuntimeException('zlib compression failed');
        }

        return $compressed;
    }

    private static function chunk(string $type, string $data): string
    {
        return pack('N', strlen($data)) . $type . $data . pack('N', crc32($type . $data));
    }

    private static function header(int $width, int $height, int $depth, int $colorType): string
    {
        return self::chunk('IHDR', pack('NNCCCCC', $width, $height, $depth, $colorType, 0, 0, 0));
    }

    /**
     * Per-row PNG filtering: tries None/Sub/Up/Paeth and keeps the row with the smallest sum of
     * absolute values.
     *
     * @param array<int, int> $raw
     */
    private static function filterAdaptive(array $raw, int $rowBytes, int $bpp, int $height): string
    {
        $out = '';
        $filters = [0, 1, 2, 4];
        for ($row = 0; $row < $height; ++$row) {
            $base = $row * $rowBytes;
            $prevBase = $base - $rowBytes;
            $scores = [0, 0, 0, 0];
            $candidates = ['', '', '', ''];
            for ($i = 0; $i < $rowBytes; ++$i) {
                $x = $raw[$base + $i];
                $a = $i >= $bpp ? $raw[$base + $i - $bpp] : 0;
                $b = $row > 0 ? $raw[$prevBase + $i] : 0;
                $c = $row > 0 && $i >= $bpp ? $raw[$prevBase + $i - $bpp] : 0;
                $p = $a + $b - $c;
                $pa = abs($p - $a);
                $pb = abs($p - $b);
                $pc = abs($p - $c);
                $paeth = $pa <= $pb && $pa <= $pc ? $a : ($pb <= $pc ? $b : $c);
                $predicted = [0, $a, $b, $paeth];
                foreach ($predicted as $f => $pred) {
                    $value = ($x - $pred) & 0xFF;
                    $candidates[$f] .= chr($value);
                    $scores[$f] += $value < 128 ? $value : 256 - $value;
                }
            }
            $best = 0;
            for ($f = 1; $f < 4; ++$f) {
                if ($scores[$f] < $scores[$best]) {
                    $best = $f;
                }
            }
            $out .= chr($filters[$best]) . $candidates[$best];
        }

        return $out;
    }
}
