<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Motion;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Motion\JsHypot;
use TejaratShayan\Kelid\Motion\TraceCheck;
use TejaratShayan\Kelid\Motion\TraceInput;
use TejaratShayan\Kelid\Motion\TraceLimits;
use TejaratShayan\Kelid\Motion\TraceSample;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Tests\Support\TraceFixtures as F;

final class TraceCheckTest extends TestCase
{
    private const PIECE = ['size' => 70, 'startX' => 6, 'startY' => 206];

    /** @param list<TraceSample>|null $trace */
    private static function slider(?array $trace, float $x = 180, float $y = 60): ?string
    {
        return TraceCheck::check(new TraceInput('slider', 'pointer', $trace, $x, $y, self::PIECE));
    }

    /** @return list<TraceSample> */
    private static function drag(int $seed = 7, int $durationMs = 900): array
    {
        return F::humanDrag(30, 215, $seed, $durationMs, 230, 95);
    }

    /**
     * @param list<TraceSample> $trace
     * @param callable(int, int): int $fn
     *
     * @return list<TraceSample>
     */
    private static function withT(array $trace, callable $fn): array
    {
        return F::mapSamples($trace, static fn(TraceSample $s, int $i): TraceSample => new TraceSample($fn($s->t, $i), $s->x, $s->y));
    }

    /**
     * @param list<float|int> $xs
     *
     * @return list<TraceSample>
     */
    private static function keys(array $xs, float $y = 0): array
    {
        $out = [];
        foreach ($xs as $i => $x) {
            $out[] = new TraceSample(400 * ($i + 1) + ($i % 3) * 37, $x, $y);
        }

        return $out;
    }

    public function testAcceptsHumanLikeDrags(): void
    {
        foreach ([1, 2, 3, 4, 5] as $seed) {
            self::assertNull(self::slider(self::drag($seed, 600 + $seed * 150)), "seed $seed");
        }
    }

    public function testAcceptsHumanCircularMotionForRotate(): void
    {
        $arc = F::mapSamples(F::humanDrag(0, 100, 9, 1100), static fn(TraceSample $s): TraceSample => new TraceSample(
            $s->t,
            100 + 60 * cos($s->x / 50),
            100 + 60 * sin($s->x / 50),
        ));
        self::assertNull(TraceCheck::check(new TraceInput('rotate', 'pointer', $arc)));
    }

    public function testRejectsAbsentTraceTooFewSamplesAndZeroDuration(): void
    {
        self::assertSame('no-trace', self::slider(null));
        self::assertSame('too-few-samples', self::slider([new TraceSample(0, 8, 80), new TraceSample(5, 188, 80)]));
        $instant = [];
        for ($i = 0; $i < 12; ++$i) {
            $instant[] = new TraceSample(0, $i * 10, 80 + $i);
        }
        self::assertSame('too-fast', self::slider($instant));
    }

    public function testRejectsConstantVelocityEvenWithNoise(): void
    {
        $noisy = F::mapSamples(F::linearScript(30, 215), static fn(TraceSample $s, int $i): TraceSample => new TraceSample($s->t, $s->x, 230 - $i * 6.75 + ($i % 3)));
        self::assertSame('constant-speed', self::slider($noisy));
    }

    public function testRejectsMetronomeAndRulerLine(): void
    {
        $eased = self::drag(2);
        self::assertSame('metronome', self::slider(self::withT($eased, static fn(int $t, int $i): int => $i * 16)));
        $first = $eased[0];
        $last = $eased[count($eased) - 1];
        $ruler = F::mapSamples($eased, static fn(TraceSample $s): TraceSample => new TraceSample(
            $s->t,
            $s->x,
            $first->y + ($last->y - $first->y) * (($s->x - $first->x) / ($last->x - $first->x)),
        ));
        self::assertSame('ruler-line', self::slider($ruler));
    }

    public function testRejectsImpossibleSpeedAndTeleport(): void
    {
        $fast = self::drag(3);
        $fast[5] = new TraceSample($fast[5]->t, 4000, $fast[5]->y);
        self::assertSame('impossible-speed', self::slider($fast));

        $base = self::drag(3);
        $jump = $base;
        $jump[6] = new TraceSample($base[5]->t, 3000, $base[6]->y);
        self::assertContains(self::slider($jump), ['teleport', 'impossible-speed']);

        $teleport = $base;
        $teleport[6] = new TraceSample($base[5]->t, $base[5]->x + 30, $base[5]->y);
        self::assertSame('teleport', self::slider($teleport));
    }

    public function testRejectsTimeBackwardsAndPathsThatMissTheAnswer(): void
    {
        $backwards = self::drag(4);
        $backwards[10] = new TraceSample(1, $backwards[10]->x, $backwards[10]->y);
        self::assertSame('time-goes-backwards', self::slider($backwards));
        self::assertSame('path-does-not-reach-answer', self::slider(F::humanDrag(8, 40, 4, 900, 230, 200), 250));
        self::assertSame('path-does-not-reach-answer', self::slider(F::humanDrag(30, 215, 4, 900, 230, 20)));
    }

    public function testRefusesNonFiniteNegativeAndOversizedSamples(): void
    {
        $base = self::drag(2);
        $nan = [...array_slice($base, 0, 5), new TraceSample(300, NAN, 50), ...array_slice($base, 5)];
        self::assertSame('invalid-sample', self::slider($nan));
        $infinite = [...array_slice($base, 0, 5), new TraceSample(300, INF, 50), ...array_slice($base, 5)];
        self::assertSame('invalid-sample', self::slider($infinite));
        self::assertSame('invalid-sample', self::slider(self::withT($base, static fn(int $t): int => $t - 100)));
        $many = [];
        for ($i = 0; $i < 401; ++$i) {
            $many[] = new TraceSample($i * 20, $i, 0);
        }
        self::assertSame('too-many-samples', self::slider($many));
        self::assertNotSame('too-many-samples', self::slider(array_slice($many, 0, 400)));
    }

    public function testIconsTaps(): void
    {
        $points = [new Point(60, 90), new Point(200, 120), new Point(130, 170)];
        $icons = static fn(array $trace, array $taps): ?string => TraceCheck::check(new TraceInput('icons', 'pointer', $trace, taps: $taps));
        self::assertNull($icons(F::humanTaps($points), $points));
        $instant = array_map(static fn(Point $p): TraceSample => new TraceSample(0, $p->x, $p->y), $points);
        self::assertSame('taps-too-fast', $icons($instant, $points));
        $metronome = [];
        foreach ($points as $i => $p) {
            $metronome[] = new TraceSample(1000 + $i * 500, $p->x, $p->y);
        }
        self::assertSame('metronome', $icons($metronome, $points));
        self::assertSame('taps-and-trace-differ', $icons(F::humanTaps($points), array_reverse($points)));
    }

    public function testLinkDragTwoTapsAndKeys(): void
    {
        $from = new Point(62, 72);
        $to = new Point(278, 178);
        $link = static fn(string $type, ?array $trace, array $taps, string $input = 'pointer'): ?string => TraceCheck::check(new TraceInput($type, $input, $trace, taps: $taps));
        foreach (['swap', 'pair', 'shadow', 'gobang', 'keypath'] as $type) {
            foreach ([1, 2, 3] as $seed) {
                $trace = F::humanDrag($from->x, $to->x, $seed, 1000, $from->y, $to->y);
                $taps = [new Point($trace[0]->x, $trace[0]->y), new Point($trace[count($trace) - 1]->x, $trace[count($trace) - 1]->y)];
                self::assertNull($link($type, $trace, $taps), "$type $seed");
            }
        }

        $two = [new TraceSample(0, $from->x, $from->y), new TraceSample(900, $to->x, $to->y)];
        self::assertNull($link('pair', $two, [$from, $to]));
        $instant = [new TraceSample(0, $from->x, $from->y), new TraceSample(40, $to->x, $to->y)];
        self::assertSame('taps-too-fast', $link('pair', $instant, [$from, $to]));
        self::assertSame('taps-and-trace-differ', $link('pair', $two, [$to, $from]));
        self::assertSame('taps-and-trace-differ', $link('swap', $two, [$from]));
        self::assertSame('no-trace', $link('swap', null, [$from, $to]));

        $good = F::humanDrag($from->x, $to->x, 5, 1000, $from->y, $to->y);
        $goodTaps = [new Point($good[0]->x, $good[0]->y), new Point($good[count($good) - 1]->x, $good[count($good) - 1]->y)];
        self::assertSame('path-does-not-reach-answer', $link('shadow', $good, [new Point(300, 20), $goodTaps[1]]));
        self::assertSame('path-does-not-reach-answer', $link('shadow', $good, [$goodTaps[0], new Point(10, 10)]));
        self::assertSame('too-few-samples', $link('swap', array_slice($good, 0, 4), $goodTaps));
        $script = F::mapSamples(F::linearScript($from->x, $to->x), static fn(TraceSample $s, int $i): TraceSample => new TraceSample($s->t, $s->x, $from->y + $i * 5 + ($i % 3)));
        self::assertSame('constant-speed', $link('shadow', $script, [new Point($script[0]->x, $script[0]->y), new Point($script[20]->x, $script[20]->y)]));

        $keys = [];
        foreach ([20, 60, 100, 140, 180] as $i => $x) {
            $keys[] = new TraceSample(200 + $i * 130, $x, 50 + $i * 20);
        }
        $second = new Point($keys[4]->x, $keys[4]->y);
        $firstKey = new Point($keys[1]->x, $keys[1]->y);
        self::assertNull($link('swap', $keys, [$firstKey, $second], 'keyboard'));
        self::assertSame('path-does-not-reach-answer', $link('swap', $keys, [$firstKey, new Point(0, 0)], 'keyboard'));
        $burst = self::withT($keys, static fn(): int => 5);
        self::assertSame('too-fast', $link('swap', $burst, [$firstKey, $second], 'keyboard'));
    }

    public function testKeyboardSlider(): void
    {
        $presses = [];
        foreach ([20, 60, 100, 140, 180] as $i => $x) {
            $presses[] = new TraceSample(200 + $i * 130, $x, 200 - $i * 35);
        }
        $keys = static fn(array $trace, float $x = 180, float $y = 60): ?string => TraceCheck::check(new TraceInput('slider', 'keyboard', $trace, $x, $y));
        self::assertNull($keys($presses));
        self::assertSame('too-fast', $keys(self::withT($presses, static fn(): int => 5)));
        self::assertSame('path-does-not-reach-answer', $keys($presses, 120));
        self::assertSame('path-does-not-reach-answer', $keys($presses, 180, 100));
    }

    public function testKeyTraceIsTiedToRotateRingAndScaleAnswers(): void
    {
        $rotate = static fn(float $angle): ?string => TraceCheck::check(new TraceInput(
            'rotate',
            'keyboard',
            self::keys([20, 35, 50, 65, 80, 95, 110, 120.4]),
            angle: $angle,
        ));
        self::assertNull($rotate(120.4));
        self::assertSame('path-does-not-reach-answer', $rotate(300));
        // The seam: 359.8 and 0.2 are 0.4 degrees apart.
        self::assertNull(TraceCheck::check(new TraceInput('ring', 'keyboard', self::keys([350, 355, 359.8]), angle: 0.2)));
        $scale = static fn(float $value): ?string => TraceCheck::check(new TraceInput('scale', 'keyboard', self::keys([100, 90, 70]), scale: $value));
        self::assertNull($scale(0.7));
        self::assertSame('path-does-not-reach-answer', $scale(1.3));
        // A turn of more than one key step between presses is not a key.
        self::assertSame('impossible-speed', TraceCheck::check(new TraceInput('rotate', 'keyboard', self::keys([0, 16, 32]))));
    }

    public function testSingleTapOfTheOddPuzzle(): void
    {
        $tap = new Point(120, 90);
        $odd = static fn(array $trace): ?string => TraceCheck::check(new TraceInput('odd', 'pointer', $trace, taps: [$tap]));
        self::assertNull($odd([new TraceSample(900, 120, 90)]));
        self::assertSame('taps-and-trace-differ', $odd([new TraceSample(100, 5, 5), new TraceSample(900, 120, 90)]));
        self::assertSame('taps-and-trace-differ', $odd([new TraceSample(900, 124, 90)]));
    }

    public function testCheckbox(): void
    {
        $approach = F::humanDrag(5, 22, 3, 400, 3, 14);
        $last = $approach[count($approach) - 1];
        $click = ['x' => $last->x, 'y' => $last->y];
        $box = static fn(?array $trace, ?array $click, ?float $elapsed = null, string $input = 'pointer'): ?string => TraceCheck::check(new TraceInput('checkbox', $input, $trace, click: $click, elapsedMs: $elapsed));
        self::assertNull($box($approach, $click, 5000));
        self::assertNull($box($approach, $click));
        self::assertSame('no-click', $box($approach, null));
        self::assertSame('no-trace', $box(null, $click));
        self::assertNull($box(null, null, null, 'keyboard'));
        self::assertNull($box(null, null, null, 'touch'));
        self::assertSame('too-few-samples', $box(array_slice($approach, 0, 5), $click));
        self::assertSame('path-does-not-reach-answer', $box($approach, ['x' => $last->x + 7, 'y' => $last->y]));
        self::assertSame('trace-longer-than-view', $box($approach, $click, 100));
    }

    public function testEmptyTraceWithAZeroMinimumIsRefusedInsteadOfCrashing(): void
    {
        $limits = new TraceLimits(minKeySamples: 0, minDragSamples: 0);
        self::assertSame('too-few-samples', TraceCheck::check(new TraceInput('rotate', 'keyboard', []), $limits));
        self::assertSame('too-few-samples', TraceCheck::check(new TraceInput('rotate', 'pointer', []), $limits));
        self::assertSame('too-few-samples', TraceCheck::check(new TraceInput('swap', 'pointer', [], taps: [new Point(1, 1), new Point(2, 2)]), $limits));
    }

    public function testLimitsCanBeOverridden(): void
    {
        $limits = (new TraceLimits())->withOverrides(['maxSpeed' => 0.1]);
        self::assertSame(0.1, $limits->maxSpeed);
        self::assertSame(8, $limits->minDragSamples);
        self::assertSame('impossible-speed', TraceCheck::check(new TraceInput('slider', 'pointer', self::drag(1), 180, 60, self::PIECE), $limits));
    }

    /** @param array<string, mixed> $overrides */
    #[DataProvider('badOverrides')]
    public function testBadOverridesAreRefused(array $overrides): void
    {
        $this->expectException(ConfigException::class);
        (new TraceLimits())->withOverrides($overrides);
    }

    /** @return iterable<string, array{array<string, mixed>}> */
    public static function badOverrides(): iterable
    {
        yield 'unknown key' => [['maxSpeeed' => 1]];
        yield 'string' => [['maxSpeed' => '1']];
        yield 'null' => [['maxSpeed' => null]];
        yield 'bool' => [['maxSpeed' => true]];
        yield 'nan' => [['maxSpeed' => NAN]];
        yield 'infinity' => [['maxSpeed' => INF]];
        yield 'list' => [[5]];
    }

    public function testJsHypotMatchesTheKnownValues(): void
    {
        self::assertSame(5.0, JsHypot::of(3, 4));
        self::assertSame(0.0, JsHypot::of(0, -0.0));
        self::assertSame(INF, JsHypot::of(NAN, INF));
        self::assertNan(JsHypot::of(NAN, 1));
        self::assertSame(INF, JsHypot::of(-INF, 2));
        self::assertSame(3.0, JsHypot::of(-3, 0));
    }
}
