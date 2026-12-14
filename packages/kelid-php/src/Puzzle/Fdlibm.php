<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * `sin` and `cos` exactly as V8 evaluates `Math.sin` / `Math.cos` (the FreeBSD fdlibm algorithms:
 * `__kernel_sin`, `__kernel_cos`, `__ieee754_rem_pio2`). The C library of the PHP host (glibc,
 * musl ...) is accurate to well below one ulp but not bit identical to fdlibm: about one call in
 * thirty differs in the last bit, which now and then flips a pixel by one level. Going through this
 * class makes a picture identical to the reference implementation on every platform.
 *
 * Arguments beyond about 1.6 million radians (never produced by the drawing code) fall back to the
 * host functions.
 */
final class Fdlibm
{
    private const INV_PIO2 = 6.36619772367581382433e-01;
    private const PIO2_1 = 1.57079632673412561417e+00;
    private const PIO2_1T = 6.07710050650619224932e-11;
    private const PIO2_2 = 6.07710050630396597660e-11;
    private const PIO2_2T = 2.02226624879595063154e-21;
    private const PIO2_3 = 2.02226624871116645580e-21;
    private const PIO2_3T = 8.47842766036889956997e-32;

    private const S1 = -1.66666666666666324348e-01;
    private const S2 = 8.33333333332248946124e-03;
    private const S3 = -1.98412698298579493134e-04;
    private const S4 = 2.75573137070700676789e-06;
    private const S5 = -2.50507602534068634195e-08;
    private const S6 = 1.58969099521155010221e-10;

    private const C1 = 4.16666666666666019037e-02;
    private const C2 = -1.38888888888741095749e-03;
    private const C3 = 2.48015872894767294178e-05;
    private const C4 = -2.75573143513906633035e-07;
    private const C5 = 2.08757232129817482790e-09;
    private const C6 = -1.13596475577881948265e-11;

    private function __construct() {}

    public static function sin(float|int $x): float
    {
        $x = (float) $x;
        $ix = self::highWord($x) & 0x7FFFFFFF;
        if ($ix <= 0x3FE921FB) {
            return self::kernelSin($x, 0.0, false);
        }
        if ($ix >= 0x7FF00000) {
            return NAN;
        }
        if ($ix >= 0x413921FC) {
            return \sin($x);
        }
        [$n, $y0, $y1] = self::remPio2($x, $ix);

        return match ($n & 3) {
            0 => self::kernelSin($y0, $y1, true),
            1 => self::kernelCos($y0, $y1),
            2 => -self::kernelSin($y0, $y1, true),
            default => -self::kernelCos($y0, $y1),
        };
    }

    public static function cos(float|int $x): float
    {
        $x = (float) $x;
        $ix = self::highWord($x) & 0x7FFFFFFF;
        if ($ix <= 0x3FE921FB) {
            return self::kernelCos($x, 0.0);
        }
        if ($ix >= 0x7FF00000) {
            return NAN;
        }
        if ($ix >= 0x413921FC) {
            return \cos($x);
        }
        [$n, $y0, $y1] = self::remPio2($x, $ix);

        return match ($n & 3) {
            0 => self::kernelCos($y0, $y1),
            1 => -self::kernelSin($y0, $y1, true),
            2 => -self::kernelCos($y0, $y1),
            default => self::kernelSin($y0, $y1, true),
        };
    }

    /** The high 32 bits of a double (sign included, as a signed 32-bit value). */
    private static function highWord(float $x): int
    {
        /** @var array{1: int} $unpacked */
        $unpacked = unpack('N', pack('E', $x));
        $high = $unpacked[1];

        return $high >= 0x80000000 ? $high - 0x100000000 : $high;
    }

    private static function kernelSin(float $x, float $y, bool $hasTail): float
    {
        $ix = self::highWord($x) & 0x7FFFFFFF;
        if ($ix < 0x3E400000 && (int) $x === 0) {
            return $x;
        }
        $z = $x * $x;
        $v = $z * $x;
        $r = self::S2 + $z * (self::S3 + $z * (self::S4 + $z * (self::S5 + $z * self::S6)));
        if (!$hasTail) {
            return $x + $v * (self::S1 + $z * $r);
        }

        return $x - (($z * (0.5 * $y - $v * $r) - $y) - $v * self::S1);
    }

    private static function kernelCos(float $x, float $y): float
    {
        $ix = self::highWord($x) & 0x7FFFFFFF;
        if ($ix < 0x3E400000 && (int) $x === 0) {
            return 1.0;
        }
        $z = $x * $x;
        $r = $z * (self::C1 + $z * (self::C2 + $z * (self::C3 + $z * (self::C4 + $z * (self::C5 + $z * self::C6)))));
        if ($ix < 0x3FD33333) {
            return 1.0 - (0.5 * $z - ($z * $r - $x * $y));
        }
        if ($ix > 0x3FE90000) {
            $qx = 0.28125;
        } else {
            /** @var array{1: float} $unpacked */
            $unpacked = unpack('E', pack('NN', $ix - 0x00200000, 0));
            $qx = $unpacked[1];
        }
        $hz = 0.5 * $z - $qx;
        $a = 1.0 - $qx;

        return $a - ($hz - ($z * $r - $x * $y));
    }

    /**
     * Reduction of `$x` to `y0 + y1` in [-pi/4, pi/4] plus the quadrant count (|x| < 2^20 pi / 2).
     *
     * @return array{int, float, float}
     */
    private static function remPio2(float $x, int $ix): array
    {
        $hx = self::highWord($x);
        if ($ix < 0x4002D97C) {
            if ($hx > 0) {
                $z = $x - self::PIO2_1;
                if ($ix !== 0x3FF921FB) {
                    $y0 = $z - self::PIO2_1T;
                    $y1 = ($z - $y0) - self::PIO2_1T;
                } else {
                    $z -= self::PIO2_2;
                    $y0 = $z - self::PIO2_2T;
                    $y1 = ($z - $y0) - self::PIO2_2T;
                }

                return [1, $y0, $y1];
            }
            $z = $x + self::PIO2_1;
            if ($ix !== 0x3FF921FB) {
                $y0 = $z + self::PIO2_1T;
                $y1 = ($z - $y0) + self::PIO2_1T;
            } else {
                $z += self::PIO2_2;
                $y0 = $z + self::PIO2_2T;
                $y1 = ($z - $y0) + self::PIO2_2T;
            }

            return [-1, $y0, $y1];
        }
        $t = abs($x);
        $n = (int) ($t * self::INV_PIO2 + 0.5);
        $fn = (float) $n;
        $r = $t - $fn * self::PIO2_1;
        $w = $fn * self::PIO2_1T;
        $j = $ix >> 20;
        $y0 = $r - $w;
        $i = $j - ((self::highWord($y0) >> 20) & 0x7FF);
        if ($i > 16) {
            $t = $r;
            $w = $fn * self::PIO2_2;
            $r = $t - $w;
            $w = $fn * self::PIO2_2T - (($t - $r) - $w);
            $y0 = $r - $w;
            $i = $j - ((self::highWord($y0) >> 20) & 0x7FF);
            if ($i > 49) {
                $t = $r;
                $w = $fn * self::PIO2_3;
                $r = $t - $w;
                $w = $fn * self::PIO2_3T - (($t - $r) - $w);
                $y0 = $r - $w;
            }
        }
        $y1 = ($r - $y0) - $w;
        if ($hx < 0) {
            return [-$n, -$y0, -$y1];
        }

        return [$n, $y0, $y1];
    }
}
