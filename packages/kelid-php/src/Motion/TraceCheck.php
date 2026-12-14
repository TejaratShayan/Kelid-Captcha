<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Motion;

use TejaratShayan\Kelid\Puzzle\AnswerCheck;
use TejaratShayan\Kelid\Puzzle\Point;

/**
 * Behaviour check of the interaction trace sent with a puzzle answer. It rejects traces that are
 * clearly synthetic: too few samples, no duration, impossible speed, constant velocity, a perfectly
 * straight line without any jitter, metronome timing, or a path that does not lead to the answer.
 * This catches scripted answers; it does NOT stop a solver that replays or fakes a believable
 * trace (that is slowed by the other layers). The returned reason is for logs and metrics only:
 * the client is only ever told "wrong".
 */
final class TraceCheck
{
    /** Most samples a trace may hold (bounded work whatever the transport allows). */
    public const MAX_TRACE_SAMPLES = 400;

    /** Largest turn of one key or button press in the widget (degrees). */
    private const KEY_STEP_MAX = 15.5;

    /** Types answered with two points (from, to): a drag, two taps, or keys. */
    private const LINK_TYPES = ['swap', 'pair', 'shadow', 'gobang', 'keypath'];

    private function __construct() {}

    /**
     * @return string|null the reason the trace looks synthetic (for logs and metrics only), or null when it passes
     */
    public static function check(TraceInput $input, ?TraceLimits $limits = null): ?string
    {
        $limits ??= new TraceLimits();
        $trace = $input->trace;
        // A keyboard or touch activation has no pointer approach to look at (see checkCheckbox).
        if ($input->type === 'checkbox' && $input->input !== 'pointer') {
            return null;
        }
        if ($trace === null) {
            return 'no-trace';
        }
        // Bounded work: the transport limits the length, this keeps the function safe on its own.
        $count = count($trace);
        if ($count > self::MAX_TRACE_SAMPLES) {
            return 'too-many-samples';
        }
        // NaN or infinity would make every comparison below false and so wave the trace through.
        foreach ($trace as $sample) {
            if (!is_finite($sample->x) || !is_finite($sample->y) || $sample->t < 0) {
                return 'invalid-sample';
            }
        }
        for ($index = 1; $index < $count; ++$index) {
            if ($trace[$index]->t < $trace[$index - 1]->t) {
                return 'time-goes-backwards';
            }
        }
        if ($input->type === 'checkbox') {
            return self::checkCheckbox($input, $trace, $limits);
        }
        if ($input->type === 'icons') {
            return self::checkTaps($input, $trace, $limits);
        }
        if ($input->type === 'odd') {
            return self::checkSingleTap($input, $trace, $limits);
        }
        if (in_array($input->type, self::LINK_TYPES, true)) {
            return self::checkLink($input, $trace, $limits);
        }

        return $input->input === 'keyboard'
            ? self::checkKeys($input, $trace, $limits)
            : self::checkDrag($input, $trace, $limits);
    }

    /**
     * Checkbox: the samples are the pointer's approach inside the widget (relative to the box). It
     * must move like a hand (the shared motion rules, with a shorter minimum duration), end on the
     * click, and not outlast the time the box was on screen.
     *
     * @param list<TraceSample> $trace
     */
    private static function checkCheckbox(TraceInput $input, array $trace, TraceLimits $limits): ?string
    {
        $click = $input->click;
        if ($click === null) {
            return 'no-click';
        }
        if (count($trace) < $limits->minCheckboxSamples) {
            return 'too-few-samples';
        }
        $finding = self::checkMotion($trace, $limits, $limits->minCheckboxSamples, $limits->minCheckboxDurationMs);
        if ($finding !== null) {
            return $finding;
        }
        $first = $trace[0];
        $last = $trace[count($trace) - 1];
        if (JsHypot::of($last->x - $click['x'], $last->y - $click['y']) > $limits->checkboxEndDistance) {
            return 'path-does-not-reach-answer';
        }
        // Samples are timed from the first one, so the approach cannot be longer than the view time.
        if ($input->elapsedMs !== null && $last->t - $first->t > $input->elapsedMs + 50) {
            return 'trace-longer-than-view';
        }

        return null;
    }

    /** @param list<TraceSample> $trace */
    private static function checkSingleTap(TraceInput $input, array $trace, TraceLimits $limits): ?string
    {
        $taps = $input->taps ?? [];
        // One tap, one sample: the widget records exactly the tap, so extra samples are made up.
        if (count($taps) !== 1 || count($trace) !== 1) {
            return 'taps-and-trace-differ';
        }
        $tap = $taps[0];
        $last = $trace[0];
        if (JsHypot::of($tap->x - $last->x, $tap->y - $last->y) > $limits->tapMatchDistance) {
            return 'taps-and-trace-differ';
        }

        return null;
    }

    /** @param list<TraceSample> $trace */
    private static function checkDrag(TraceInput $input, array $trace, TraceLimits $limits): ?string
    {
        $finding = self::checkMotion($trace, $limits, $limits->minDragSamples, $limits->minDragDurationMs);
        if ($finding !== null) {
            return $finding;
        }
        $last = $trace[count($trace) - 1];
        $path = self::pathLength($trace);
        if ($input->type === 'slider' && $input->x !== null && $input->y !== null) {
            $piece = $input->piece;
            // The pointer ends on the piece it dragged: inside the sprite box at the claimed position.
            $size = $piece['size'] ?? 0;
            if (
                $last->x < $input->x - 8
                || $last->x > $input->x + $size + 8
                || $last->y < $input->y - 8
                || $last->y > $input->y + $size + 8
            ) {
                return 'path-does-not-reach-answer';
            }
            // The pointer must have travelled about as far as the piece did (start to answer).
            if ($piece !== null) {
                $needed = JsHypot::of($input->x - $piece['startX'], $input->y - $piece['startY']);
                if ($path < $needed * 0.5 - 10) {
                    return 'path-does-not-reach-answer';
                }
            }
        }

        return null;
    }

    /** @param list<TraceSample> $trace */
    private static function pathLength(array $trace): float
    {
        $path = 0.0;
        $count = count($trace);
        for ($index = 1; $index < $count; ++$index) {
            $a = $trace[$index - 1];
            $b = $trace[$index];
            $path += JsHypot::of($b->x - $a->x, $b->y - $a->y);
        }

        return $path;
    }

    /**
     * Does the motion look like a hand (timing, speed, jitter)? Shared by every dragging puzzle.
     *
     * @param list<TraceSample> $trace
     */
    private static function checkMotion(array $trace, TraceLimits $limits, int|float $minSamples, int|float $minDurationMs): ?string
    {
        $count = count($trace);
        // An empty trace is also refused when a limit was overridden to 0 (the reference would crash).
        if ($count === 0 || $count < $minSamples) {
            return 'too-few-samples';
        }
        $duration = $trace[$count - 1]->t - $trace[0]->t;
        if ($duration < $minDurationMs) {
            return 'too-fast';
        }
        if ($duration > $limits->maxDurationMs) {
            return 'too-slow';
        }

        $speeds = [];
        $gaps = [];
        $zeroDt = 0;
        $path = 0.0;
        for ($index = 1; $index < $count; ++$index) {
            $a = $trace[$index - 1];
            $b = $trace[$index];
            $distance = JsHypot::of($b->x - $a->x, $b->y - $a->y);
            $dt = $b->t - $a->t;
            $path += $distance;
            $gaps[] = (float) $dt;
            if ($dt === 0) {
                ++$zeroDt;
                if ($distance > $limits->maxZeroDtJump) {
                    return 'teleport';
                }
                continue;
            }
            $speed = $distance / $dt;
            if ($speed > $limits->maxSpeed) {
                return 'impossible-speed';
            }
            if ($distance > 0) {
                $speeds[] = $speed;
            }
        }
        if (fdiv($zeroDt, $count - 1) > $limits->maxZeroDtRatio) {
            return 'zero-intervals';
        }
        if ($path < $limits->minPathLength) {
            return 'no-movement';
        }
        if (count($speeds) >= 4 && self::variation($speeds) < $limits->minSpeedVariation) {
            return 'constant-speed';
        }
        if ($count >= 12 && self::variation($gaps) === 0.0) {
            return 'metronome';
        }
        if (self::lateralDeviation($trace) < $limits->minLateralDeviation) {
            return 'ruler-line';
        }

        return null;
    }

    /** @param list<TraceSample> $trace */
    private static function checkKeys(TraceInput $input, array $trace, TraceLimits $limits): ?string
    {
        $count = count($trace);
        if ($count === 0 || $count < $limits->minKeySamples) {
            return 'too-few-samples';
        }
        $first = $trace[0];
        $last = $trace[$count - 1];
        if ($last->t - $first->t < $limits->minDragDurationMs) {
            return 'too-fast';
        }
        if ($last->t - $first->t > $limits->maxDurationMs) {
            return 'too-slow';
        }
        for ($index = 1; $index < $count; ++$index) {
            if ($trace[$index]->t === $trace[$index - 1]->t) {
                return 'zero-intervals';
            }
        }
        // Keyboard samples carry the piece position (x, y): the last one is the answer.
        if (
            $input->type === 'slider'
            && $input->x !== null
            && $input->y !== null
            && JsHypot::of($last->x - $input->x, $last->y - $input->y) > 3
        ) {
            return 'path-does-not-reach-answer';
        }
        // No fixed-interval ("metronome") rule for keys: a held arrow key auto-repeats at a constant
        // rate, and timestamps are whole ms (100 ms under Firefox's resistFingerprinting), so it would
        // refuse real people while a script only needs to add jitter. The step, count and end-state
        // rules below are what tie a key trace to the answer.
        if ($input->type === 'rotate' || $input->type === 'ring') {
            // Every key press turns by at most KEY_STEP_MAX degrees, from upright at the start.
            for ($index = 1; $index < $count; ++$index) {
                $step = AnswerCheck::angleDistance($trace[$index]->x, $trace[$index - 1]->x);
                if ($step > self::KEY_STEP_MAX) {
                    return 'impossible-speed';
                }
            }
            if ($input->angle !== null) {
                if (AnswerCheck::angleDistance($last->x, $input->angle) > 0.5) {
                    return 'path-does-not-reach-answer';
                }
                // Fewer presses than the distance needs: the trace was cut or made up.
                if ($count < floor(AnswerCheck::angleDistance($input->angle, 0) / self::KEY_STEP_MAX)) {
                    return 'too-few-samples';
                }
            }
        }
        if (
            $input->type === 'scale'
            && $input->scale !== null
            && abs($last->x - $input->scale * 100) > 1
        ) {
            return 'path-does-not-reach-answer';
        }

        return null;
    }

    /**
     * Swap, pair, shadow, gobang, keypath: two points, made by one drag (grab, move, drop), by two
     * separate taps, or with the keys. The trace must lead exactly to the claimed points, so a
     * script that only posts the two coordinates has nothing believable to send.
     *
     * @param list<TraceSample> $trace
     */
    private static function checkLink(TraceInput $input, array $trace, TraceLimits $limits): ?string
    {
        $taps = $input->taps ?? [];
        if (count($taps) !== 2) {
            return 'taps-and-trace-differ';
        }
        [$from, $to] = $taps;
        if ($trace === []) {
            return 'too-few-samples';
        }
        $first = $trace[0];
        $last = $trace[count($trace) - 1];
        $at = static fn(TraceSample $sample, Point $tap): bool
            => JsHypot::of($sample->x - $tap->x, $sample->y - $tap->y) <= $limits->linkEndDistance;

        if ($input->input === 'keyboard') {
            $finding = self::checkKeys($input, $trace, $limits);
            if ($finding !== null) {
                return $finding;
            }

            return $at($last, $to) ? null : 'path-does-not-reach-answer';
        }
        if (count($trace) === 2) {
            // Two separate taps.
            if (!$at($first, $from) || !$at($last, $to)) {
                return 'taps-and-trace-differ';
            }
            $gap = $last->t - $first->t;
            if ($gap < $limits->minLinkTapGapMs) {
                return 'taps-too-fast';
            }

            return $gap > $limits->maxDurationMs ? 'too-slow' : null;
        }
        $finding = self::checkMotion($trace, $limits, $limits->minDragSamples, $limits->minDragDurationMs);
        if ($finding !== null) {
            return $finding;
        }
        if (!$at($first, $from) || !$at($last, $to)) {
            return 'path-does-not-reach-answer';
        }
        // The pointer must have travelled about as far as from one point to the other.
        $needed = JsHypot::of($to->x - $from->x, $to->y - $from->y);

        return self::pathLength($trace) < $needed * 0.5 - 10 ? 'path-does-not-reach-answer' : null;
    }

    /** @param list<TraceSample> $trace */
    private static function checkTaps(TraceInput $input, array $trace, TraceLimits $limits): ?string
    {
        $taps = $input->taps ?? [];
        $count = count($trace);
        if ($taps === [] || $count !== count($taps)) {
            return 'taps-and-trace-differ';
        }
        foreach ($taps as $index => $tap) {
            $sample = $trace[$index];
            if (JsHypot::of($tap->x - $sample->x, $tap->y - $sample->y) > $limits->tapMatchDistance) {
                return 'taps-and-trace-differ';
            }
        }
        $gaps = [];
        for ($index = 1; $index < $count; ++$index) {
            $gap = $trace[$index]->t - $trace[$index - 1]->t;
            if ($gap < $limits->minTapGapMs) {
                return 'taps-too-fast';
            }
            $gaps[] = (float) $gap;
        }
        $span = $trace[$count - 1]->t - $trace[0]->t;
        if ($span < $limits->minTapSpanMs) {
            return 'too-fast';
        }
        if ($span > $limits->maxDurationMs) {
            return 'too-slow';
        }
        if (count($gaps) >= 2 && self::variation($gaps) === 0.0) {
            return 'metronome';
        }

        return null;
    }

    /**
     * Standard deviation divided by the mean (0 for an empty or constant list).
     *
     * @param list<float> $values
     */
    private static function variation(array $values): float
    {
        $count = count($values);
        if ($count === 0) {
            return 0.0;
        }
        $sum = 0.0;
        foreach ($values as $value) {
            $sum += $value;
        }
        $mean = $sum / $count;
        if ($mean === 0.0) {
            return 0.0;
        }
        $squares = 0.0;
        foreach ($values as $value) {
            $diff = $value - $mean;
            $squares += $diff * $diff;
        }

        return sqrt($squares / $count) / $mean;
    }

    /**
     * Largest distance of a sample from the straight line first -> last (path length if closed).
     *
     * @param list<TraceSample> $trace
     */
    private static function lateralDeviation(array $trace): float
    {
        $a = $trace[0];
        $b = $trace[count($trace) - 1];
        $dx = $b->x - $a->x;
        $dy = $b->y - $a->y;
        $length = JsHypot::of($dx, $dy);
        $widest = 0.0;
        foreach ($trace as $sample) {
            $distance = $length === 0.0
                ? JsHypot::of($sample->x - $a->x, $sample->y - $a->y)
                : abs($dy * ($sample->x - $a->x) - $dx * ($sample->y - $a->y)) / $length;
            if ($distance > $widest) {
                $widest = $distance;
            }
        }

        return $widest;
    }
}
