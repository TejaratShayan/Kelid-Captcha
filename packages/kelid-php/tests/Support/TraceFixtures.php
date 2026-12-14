<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use Closure;
use TejaratShayan\Kelid\Motion\TraceSample;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Point;

/** Deterministic traces for the trace-check tests (a port of the reference test fixtures). */
final class TraceFixtures
{
    private function __construct() {}

    /** @return Closure(): float */
    public static function seeded(int $seed): Closure
    {
        $state = ($seed & 0xFFFFFFFF) ?: 1;

        return static function () use (&$state): float {
            $state = (Num::imul($state, 1664525) + 1013904223) & 0xFFFFFFFF;

            return $state / 4294967296;
        };
    }

    /**
     * A believable drag from `$fromX` to `$toX`: minimum-jerk speed profile, irregular 14-19 ms
     * sampling and a wobbling y (from `$fromY` to `$toY`), like a hand with a mouse or finger.
     *
     * @return list<TraceSample>
     */
    public static function humanDrag(float $fromX, float $toX, int $seed = 7, int $durationMs = 900, float $fromY = 80, float $toY = 80): array
    {
        $random = self::seeded($seed);
        $samples = [];
        $t = 0.0;
        $wobble = 0.0;
        $baseY = static fn(float $progress): float => $fromY + ($toY - $fromY) * $progress;
        while ($t < $durationMs) {
            $tau = $t / $durationMs;
            $progress = 10 * $tau ** 3 - 15 * $tau ** 4 + 6 * $tau ** 5;
            $wobble += ($random() - 0.5) * 1.6;
            $samples[] = new TraceSample(
                Num::round($t),
                Num::round(($fromX + ($toX - $fromX) * $progress) * 10) / 10,
                Num::round(($baseY($progress) + $wobble) * 10) / 10,
            );
            $t += 14 + $random() * 5;
        }
        $samples[] = new TraceSample($durationMs, $toX, Num::round(($baseY(1) + $wobble) * 10) / 10);

        return $samples;
    }

    /**
     * Taps with human-ish gaps (about 0.7 - 1.4 s apart).
     *
     * @param list<Point> $points
     *
     * @return list<TraceSample>
     */
    public static function humanTaps(array $points, int $seed = 3): array
    {
        $random = self::seeded($seed);
        $t = 600;
        $samples = [];
        foreach ($points as $point) {
            $t += 700 + Num::round($random() * 700);
            $samples[] = new TraceSample($t, $point->x, $point->y);
        }

        return $samples;
    }

    /**
     * What a naive script sends: linear interpolation at a fixed rate and a constant speed.
     *
     * @return list<TraceSample>
     */
    public static function linearScript(float $fromX, float $toX, int $steps = 20, int $stepMs = 25): array
    {
        $samples = [];
        for ($i = 0; $i <= $steps; ++$i) {
            $samples[] = new TraceSample($i * $stepMs, $fromX + (($toX - $fromX) * $i) / $steps, 80.0);
        }

        return $samples;
    }

    /**
     * @param list<TraceSample> $trace
     * @param callable(TraceSample, int): TraceSample $fn
     *
     * @return list<TraceSample>
     */
    public static function mapSamples(array $trace, callable $fn): array
    {
        $out = [];
        foreach ($trace as $i => $sample) {
            $out[] = $fn($sample, $i);
        }

        return $out;
    }
}
