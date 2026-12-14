<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Motion;

use PHPUnit\Framework\Attributes\CoversNothing;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\Solution;
use TejaratShayan\Kelid\Motion\TraceCheck;
use TejaratShayan\Kelid\Motion\TraceInput;
use TejaratShayan\Kelid\Motion\TraceLimits;
use TejaratShayan\Kelid\Motion\TraceSample;
use TejaratShayan\Kelid\Puzzle\Accessible;
use TejaratShayan\Kelid\Puzzle\AnswerCheck;
use TejaratShayan\Kelid\Puzzle\Point;

/**
 * Golden vectors made by the Node reference (tools/vectors-trace.mjs): every input is run through
 * the PHP port and must give the very same finding / verdict / number.
 */
#[CoversNothing]
final class TraceVectorsTest extends TestCase
{
    private const MAX_REPORTED = 15;

    /** @var list<array<string, mixed>> */
    private static array $cases = [];

    public static function setUpBeforeClass(): void
    {
        $json = file_get_contents(__DIR__ . '/../Fixtures/trace-answer-vectors.json');
        self::assertNotFalse($json);
        /** @var array{cases: list<array<string, mixed>>} $data */
        $data = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
        self::$cases = $data['cases'];
    }

    public function testTraceVectors(): void
    {
        $this->assertAllMatch('trace', function (array $case): array {
            /** @var array<string, mixed> $input */
            $input = $case['input'];
            /** @var array<string, int|float> $overrides */
            $overrides = $case['limits'] ?? [];
            $limits = (new TraceLimits())->withOverrides($overrides);
            // The reference crashes on an empty trace when a minimum was overridden to 0; PHP refuses it.
            $expected = is_string($case['expected']) && str_starts_with($case['expected'], 'THROWS:')
                ? 'too-few-samples'
                : $case['expected'];

            return [$expected, TraceCheck::check(self::traceInput($input), $limits)];
        });
    }

    public function testAnswerVectors(): void
    {
        $this->assertAllMatch('answer', function (array $case): array {
            /** @var array<string, mixed> $s */
            $s = $case['solution'];
            $solution = new Solution(
                id: 'xxxxxxxx',
                x: self::num($s['x'] ?? null),
                y: self::num($s['y'] ?? null),
                angle: self::num($s['angle'] ?? null),
                scale: self::num($s['scale'] ?? null),
                taps: isset($s['taps']) ? self::points($s['taps']) : null,
                text: isset($s['text']) && is_string($s['text']) ? $s['text'] : null,
            );
            /** @var \TejaratShayan\Kelid\Puzzle\PuzzleAnswer $answer */
            $answer = $case['answer'];

            return [$case['expected'], AnswerCheck::isCorrect($answer, $solution)];
        });
    }

    public function testAngleDistanceVectors(): void
    {
        $this->assertAllMatch('angle', static function (array $case): array {
            $expected = self::num($case['expected']);
            $actual = AnswerCheck::angleDistance(self::num($case['a']) ?? 0.0, self::num($case['b']) ?? 0.0);
            if (is_float($expected) && is_nan($expected)) {
                return [true, is_nan($actual)];
            }

            return [(float) $expected, $actual];
        });
    }

    public function testNormalizeVectors(): void
    {
        $this->assertAllMatch('normalize', static function (array $case): array {
            /** @var string $raw */
            $raw = $case['raw'];

            return [$case['expected'], Accessible::normalize($raw)];
        });
    }

    public function testFixtureIsLargeEnoughToMeanSomething(): void
    {
        $this->assertGreaterThan(3000, count(self::$cases));
    }

    /** @param callable(array<string, mixed>): array{mixed, mixed} $run returns [expected, actual] */
    private function assertAllMatch(string $kind, callable $run): void
    {
        $seen = 0;
        $mismatches = [];
        foreach (self::$cases as $index => $case) {
            if ($case['kind'] !== $kind) {
                continue;
            }
            ++$seen;
            [$expected, $actual] = $run($case);
            if ($expected !== $actual && count($mismatches) < self::MAX_REPORTED) {
                $mismatches[] = sprintf(
                    "#%d expected %s, got %s\n%s",
                    $index,
                    var_export($expected, true),
                    var_export($actual, true),
                    substr(json_encode($case, JSON_PARTIAL_OUTPUT_ON_ERROR) ?: '', 0, 400),
                );
            }
        }
        $this->assertGreaterThan(0, $seen);
        $this->assertSame([], $mismatches, "Mismatches for '$kind':\n" . implode("\n", $mismatches));
    }

    /** A JSON number, or one of the strings the generator writes for a non-finite value. */
    private static function num(mixed $value): int|float|null
    {
        return match (true) {
            $value === null => null,
            $value === 'NaN' => NAN,
            $value === 'Infinity' => INF,
            $value === '-Infinity' => -INF,
            default => is_int($value) || is_float($value) ? $value : null,
        };
    }

    /** @return list<Point> */
    private static function points(mixed $taps): array
    {
        $points = [];
        /** @var list<array{x: mixed, y: mixed}> $taps */
        foreach ($taps as $tap) {
            $points[] = new Point((float) self::num($tap['x']), (float) self::num($tap['y']));
        }

        return $points;
    }

    /** @param array<string, mixed> $input */
    private static function traceInput(array $input): TraceInput
    {
        $trace = null;
        if (isset($input['trace']) && is_array($input['trace'])) {
            $trace = [];
            /** @var list<array{t: int, x: mixed, y: mixed}> $samples */
            $samples = $input['trace'];
            foreach ($samples as $sample) {
                $trace[] = new TraceSample($sample['t'], (float) self::num($sample['x']), (float) self::num($sample['y']));
            }
        }
        $piece = null;
        if (isset($input['piece']) && is_array($input['piece'])) {
            $piece = ['size' => $input['piece']['size'], 'startX' => $input['piece']['startX'], 'startY' => $input['piece']['startY']];
        }
        $click = null;
        if (isset($input['click']) && is_array($input['click'])) {
            $click = ['x' => $input['click']['x'], 'y' => $input['click']['y']];
        }
        $x = self::num($input['x'] ?? null);
        $y = self::num($input['y'] ?? null);
        $angle = self::num($input['angle'] ?? null);
        $scale = self::num($input['scale'] ?? null);

        /** @var string $type */
        $type = $input['type'];
        /** @var string $mode */
        $mode = $input['input'];
        /** @var int|float|null $elapsed */
        $elapsed = $input['elapsedMs'] ?? null;

        return new TraceInput(
            $type,
            $mode,
            $trace,
            $x === null ? null : (float) $x,
            $y === null ? null : (float) $y,
            $piece,
            isset($input['taps']) ? self::points($input['taps']) : null,
            $angle === null ? null : (float) $angle,
            $scale === null ? null : (float) $scale,
            $click,
            $elapsed,
        );
    }
}
