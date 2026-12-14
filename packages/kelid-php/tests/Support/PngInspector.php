<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use RuntimeException;

/**
 * PNG structure helpers for the golden vectors (twin of tools/lib/png-inspect.mjs). The zlib byte
 * stream of Node and PHP may differ, so pictures are compared through their chunks and the
 * INFLATED image data, and through the decoded scanlines.
 */
final class PngInspector
{
    private const SIGNATURE = "\x89PNG\r\n\x1a\n";

    private function __construct() {}

    /**
     * @return array{width: int, height: int, chunks: list<string>, ihdr: string, plte: string|null, other: string|null, idat: string, idatBytes: int, colorType: int}
     */
    public static function inspect(string $png): array
    {
        $parsed = self::parse($png);

        return [
            'width' => $parsed['width'],
            'height' => $parsed['height'],
            'chunks' => $parsed['chunks'],
            'ihdr' => hash('sha256', $parsed['ihdr']),
            'plte' => $parsed['plte'] === null ? null : hash('sha256', $parsed['plte']),
            'other' => $parsed['other'],
            'idat' => hash('sha256', $parsed['raw']),
            'idatBytes' => strlen($parsed['raw']),
            'colorType' => $parsed['colorType'],
        ];
    }

    /**
     * Decodes the scanlines (reverses the PNG row filters) of an 8 bit PNG.
     *
     * @return array{width: int, height: int, colorType: int, palette: string, pixels: string}
     */
    public static function decode(string $png): array
    {
        $parsed = self::parse($png);
        $bpp = match ($parsed['colorType']) {
            3 => 1,
            6 => 4,
            2 => 3,
            default => throw new RuntimeException('unsupported colour type'),
        };
        $rowBytes = $parsed['width'] * $bpp;
        $raw = $parsed['raw'];
        $pixels = '';
        $previous = array_fill(0, $rowBytes, 0);
        for ($row = 0; $row < $parsed['height']; ++$row) {
            $filter = ord($raw[$row * ($rowBytes + 1)]);
            /** @var list<int> $line */
            $line = array_values(unpack('C*', substr($raw, $row * ($rowBytes + 1) + 1, $rowBytes)) ?: []);
            for ($i = 0; $i < $rowBytes; ++$i) {
                $a = $i >= $bpp ? $line[$i - $bpp] : 0;
                $b = $previous[$i];
                $c = $i >= $bpp ? $previous[$i - $bpp] : 0;
                $line[$i] = ($line[$i] + match ($filter) {
                    0 => 0,
                    1 => $a,
                    2 => $b,
                    3 => ($a + $b) >> 1,
                    4 => self::paeth($a, $b, $c),
                    default => throw new RuntimeException('bad filter'),
                }) & 0xFF;
            }
            $pixels .= pack('C*', ...$line);
            $previous = $line;
        }

        return [
            'width' => $parsed['width'],
            'height' => $parsed['height'],
            'colorType' => $parsed['colorType'],
            'palette' => $parsed['plte'] ?? '',
            'pixels' => $pixels,
        ];
    }

    private static function paeth(int $a, int $b, int $c): int
    {
        $p = $a + $b - $c;
        $pa = abs($p - $a);
        $pb = abs($p - $b);
        $pc = abs($p - $c);

        return $pa <= $pb && $pa <= $pc ? $a : ($pb <= $pc ? $b : $c);
    }

    /**
     * @return array{width: int, height: int, colorType: int, chunks: list<string>, ihdr: string, plte: string|null, other: string|null, raw: string}
     */
    private static function parse(string $png): array
    {
        if (!str_starts_with($png, self::SIGNATURE)) {
            throw new RuntimeException('not a PNG');
        }
        $offset = 8;
        $length = strlen($png);
        $chunks = [];
        $idat = '';
        $ihdr = '';
        $plte = null;
        $other = '';
        $previous = '';
        while ($offset < $length) {
            /** @var array{1: int} $size */
            $size = unpack('N', $png, $offset);
            $type = substr($png, $offset + 4, 4);
            $data = substr($png, $offset + 8, $size[1]);
            $offset += 12 + $size[1];
            if ($type !== 'IDAT' || $previous !== 'IDAT') {
                $chunks[] = $type;
            }
            $previous = $type;
            if ($type === 'IDAT') {
                $idat .= $data;
            } elseif ($type === 'IHDR') {
                $ihdr = $data;
            } elseif ($type === 'PLTE') {
                $plte = $data;
            } elseif ($type !== 'IEND') {
                $other .= $type . $data;
            }
        }
        $raw = zlib_decode($idat);
        if ($raw === false) {
            throw new RuntimeException('bad zlib stream');
        }
        /** @var array{1: int, 2: int} $dimensions */
        $dimensions = unpack('N2', $ihdr);

        return [
            'width' => $dimensions[1],
            'height' => $dimensions[2],
            'colorType' => ord($ihdr[9]),
            'chunks' => $chunks,
            'ihdr' => $ihdr,
            'plte' => $plte,
            'other' => $other === '' ? null : hash('sha256', $other),
            'raw' => $raw,
        ];
    }
}
