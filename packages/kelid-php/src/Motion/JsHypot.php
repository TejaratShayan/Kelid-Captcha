<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Motion;

/**
 * `Math.hypot` of two numbers exactly as V8 computes it (scale by the largest magnitude, Kahan
 * sum of the squares, square root, scale back). The C library `hypot()` can differ in the last
 * bit, which would flip a comparison that sits exactly on a limit.
 */
final class JsHypot
{
    private function __construct() {}

    public static function of(float $a, float $b): float
    {
        if (is_nan($a) || is_nan($b)) {
            // An infinite argument wins over NaN, as in the specification.
            return is_infinite($a) || is_infinite($b) ? INF : NAN;
        }
        $abs = [abs($a), abs($b)];
        $max = max($abs[0], $abs[1]);
        if ($max === INF) {
            return INF;
        }
        if ($max === 0.0) {
            return 0.0;
        }
        $sum = 0.0;
        $compensation = 0.0;
        foreach ($abs as $value) {
            $n = $value / $max;
            $summand = $n * $n - $compensation;
            $preliminary = $sum + $summand;
            $compensation = ($preliminary - $sum) - $summand;
            $sum = $preliminary;
        }

        return sqrt($sum) * $max;
    }
}
