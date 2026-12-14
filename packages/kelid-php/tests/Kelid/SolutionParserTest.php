<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\SolutionParser;

/** The trust boundary: port of `parseSolution` tests (kelid.test.ts, checkbox.test.ts, security). */
final class SolutionParserTest extends TestCase
{
    private const ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    /** @return array<string, mixed> */
    private static function keyboardAnswer(): array
    {
        return [
            'id' => self::ID, 'powNumber' => 0, 'type' => 'checkbox', 'input' => 'keyboard',
            'click' => ['x' => 150, 'y' => 28], 'box' => ['width' => 300, 'height' => 56], 'elapsedMs' => 2500,
        ];
    }

    public function testAcceptsAWellFormedCheckboxPayload(): void
    {
        $solution = SolutionParser::parse(self::keyboardAnswer());
        self::assertNotNull($solution);
        self::assertSame('checkbox', $solution->type);
        self::assertSame('keyboard', $solution->input);
        self::assertSame(['x' => 150.0, 'y' => 28.0], $solution->click);
        self::assertSame(['width' => 300.0, 'height' => 56.0], $solution->box);
        self::assertSame(2500.0, $solution->elapsedMs);
        self::assertSame('touch', SolutionParser::parse(['input' => 'touch'] + self::keyboardAnswer())?->input);
    }

    public function testAcceptsAPuzzleSolution(): void
    {
        $solution = SolutionParser::parse([
            'id' => self::ID, 'powNumber' => 17, 'type' => 'slider', 'x' => 180.5, 'y' => -3, 'angle' => -90, 'scale' => 1.3,
            'taps' => [['x' => 1, 'y' => 2]], 'text' => 'abc', 'input' => 'pointer',
            'trace' => [['t' => 0, 'x' => 1.5, 'y' => 2], ['t' => 20, 'x' => 2, 'y' => 3]],
        ]);
        self::assertNotNull($solution);
        self::assertSame(17, $solution->powNumber);
        self::assertSame(180.5, $solution->x);
        self::assertSame(-3.0, $solution->y);
        self::assertSame(-90.0, $solution->angle);
        self::assertSame(1.3, $solution->scale);
        self::assertCount(1, $solution->taps ?? []);
        self::assertSame('abc', $solution->text);
        self::assertSame(20, $solution->trace[1]->t ?? null);
    }

    /** @return iterable<string, array{array<string, mixed>}> */
    public static function rejected(): iterable
    {
        yield 'NaN click' => [['click' => ['x' => NAN, 'y' => 1]]];
        yield 'infinite click' => [['click' => ['x' => INF, 'y' => 1]]];
        yield 'click as array' => [['click' => [1, 2]]];
        yield 'click without y' => [['click' => ['x' => 1]]];
        yield 'click null' => [['click' => null]];
        yield 'string coordinates' => [['click' => ['x' => '1', 'y' => '2']]];
        yield 'NaN elapsed' => [['elapsedMs' => NAN]];
        yield 'negative elapsed' => [['elapsedMs' => -1]];
        yield 'huge elapsed' => [['elapsedMs' => 1e12]];
        yield 'elapsed just over an hour' => [['elapsedMs' => 3_600_001]];
        yield 'tiny box' => [['box' => ['width' => 2, 'height' => 56]]];
        yield 'huge box' => [['box' => ['width' => 5000, 'height' => 56]]];
        yield 'box just over' => [['box' => ['width' => 601, 'height' => 56]]];
        yield 'box just under' => [['box' => ['width' => 7.99, 'height' => 56]]];
        yield 'NaN box' => [['box' => ['width' => NAN, 'height' => 56]]];
        yield 'box as number' => [['box' => 5]];
        yield 'box as list' => [['box' => [300, 56]]];
        yield 'box null' => [['box' => null]];
        yield 'unknown input' => [['input' => 'gamepad']];
        yield 'input null' => [['input' => null]];
        yield 'input array' => [['input' => ['pointer']]];
        yield 'unknown type' => [['type' => 'checkbox2']];
        yield 'type null' => [['type' => null]];
        yield 'type number' => [['type' => 5]];
        yield '401 trace samples' => [['trace' => array_map(static fn(int $t): array => ['t' => $t, 'x' => 1, 'y' => 1], range(0, 400))]];
        yield 'NaN in trace' => [['trace' => [['t' => 0, 'x' => NAN, 'y' => 1]]]];
        yield 'fractional t' => [['trace' => [['t' => 0.5, 'x' => 1, 'y' => 1]]]];
        yield 'negative t' => [['trace' => [['t' => -1, 'x' => 1, 'y' => 1]]]];
        yield 't over an hour' => [['trace' => [['t' => 3_600_001, 'x' => 1, 'y' => 1]]]];
        yield 'sample without t' => [['trace' => [['x' => 1, 'y' => 1]]]];
        yield 'sample not an object' => [['trace' => ['abc']]];
        yield 'trace not an array' => [['trace' => 'abc']];
        yield 'trace as object' => [['trace' => ['a' => ['t' => 0, 'x' => 1, 'y' => 1]]]];
        yield 'trace null' => [['trace' => null]];
        yield 'seven taps' => [['taps' => array_fill(0, 7, ['x' => 1, 'y' => 1])]];
        yield 'taps not an array' => [['taps' => 'x']];
        yield 'tap without y' => [['taps' => [['x' => 1]]]];
        yield 'tap out of range' => [['taps' => [['x' => 4001, 'y' => 1]]]];
        yield 'tap null' => [['taps' => [null]]];
        yield 'x out of range' => [['x' => 4001]];
        yield 'x below range' => [['x' => -1001]];
        yield 'x string' => [['x' => '5']];
        yield 'x null' => [['x' => null]];
        yield 'x bool' => [['x' => true]];
        yield 'y infinite' => [['y' => INF]];
        yield 'angle over 720' => [['angle' => 721]];
        yield 'angle under -720' => [['angle' => -720.5]];
        yield 'angle NaN' => [['angle' => NAN]];
        yield 'angle null' => [['angle' => null]];
        yield 'scale too small' => [['scale' => 0.19]];
        yield 'scale too large' => [['scale' => 3.01]];
        yield 'scale zero' => [['scale' => 0]];
        yield 'text too long' => [['text' => str_repeat('a', 129)]];
        yield 'text of 65 astral characters (130 units)' => [['text' => str_repeat("\u{1F600}", 65)]];
        yield 'text array' => [['text' => ['a']]];
        yield 'text number' => [['text' => 5]];
        yield 'negative powNumber' => [['powNumber' => -1]];
        yield 'fractional powNumber' => [['powNumber' => 1.5]];
        yield 'string powNumber' => [['powNumber' => '5']];
        yield 'bool powNumber' => [['powNumber' => true]];
        yield 'infinite powNumber' => [['powNumber' => INF]];
        yield 'array powNumber' => [['powNumber' => [1]]];
    }

    /** @param array<string, mixed> $overrides */
    #[DataProvider('rejected')]
    public function testRejects(array $overrides): void
    {
        self::assertNull(SolutionParser::parse($overrides + self::keyboardAnswer()));
    }

    /** @return iterable<string, array{mixed}> */
    public static function notASolution(): iterable
    {
        yield 'string' => ['nope'];
        yield 'null' => [null];
        yield 'number' => [5];
        yield 'bool' => [true];
        yield 'list' => [[1, 2]];
        yield 'list of objects' => [[['id' => self::ID]]];
        yield 'empty' => [[]];
        yield 'no id' => [['powNumber' => 1]];
        yield 'short id' => [['id' => 'x']];
        yield 'id of 31 characters' => [['id' => str_repeat('a', 31)]];
        yield 'id of 33 characters' => [['id' => str_repeat('a', 33)]];
        yield 'upper-case id' => [['id' => str_repeat('A', 32)]];
        yield 'non-hex id' => [['id' => str_repeat('g', 32)]];
        yield 'id with a trailing newline' => [['id' => self::ID . "\n"]];
        yield 'numeric id' => [['id' => 12345678901234567890123456789012]];
        yield 'id array' => [['id' => [self::ID]]];
    }

    #[DataProvider('notASolution')]
    public function testRejectsWhatIsNotASolution(mixed $raw): void
    {
        self::assertNull(SolutionParser::parse($raw));
    }

    public function testBoundariesAreInclusive(): void
    {
        $ok = [
            ['x' => -1000], ['x' => 4000], ['y' => -1000], ['y' => 4000], ['angle' => 720], ['angle' => -720],
            ['scale' => 0.2], ['scale' => 3], ['text' => str_repeat('a', 128)], ['text' => str_repeat("\u{1F600}", 64)],
            ['text' => str_repeat('é', 128)], ['text' => ''],
            ['box' => ['width' => 8, 'height' => 600]], ['elapsedMs' => 0], ['elapsedMs' => 3_600_000],
            ['powNumber' => 0], ['powNumber' => 5.0], ['powNumber' => null], ['powNumber' => 50_000_000],
            ['taps' => []], ['taps' => array_fill(0, 6, ['x' => 1, 'y' => 1])], ['trace' => []],
            ['trace' => [['t' => 3_600_000, 'x' => -1000, 'y' => 4000]]],
            ['trace' => array_map(static fn(int $t): array => ['t' => $t, 'x' => 1, 'y' => 1], range(1, 400))],
            ['type' => 'keypath'], ['type' => 'checkbox'], ['input' => 'touch'],
        ];
        foreach ($ok as $overrides) {
            self::assertNotNull(SolutionParser::parse($overrides + self::keyboardAnswer()), json_encode($overrides, JSON_PARTIAL_OUTPUT_ON_ERROR) ?: '');
        }
        self::assertSame(5, SolutionParser::parse(['powNumber' => 5.0] + self::keyboardAnswer())?->powNumber);
        self::assertSame(0, SolutionParser::parse(['powNumber' => null] + self::keyboardAnswer())?->powNumber);
    }

    public function testMissingOptionalFieldsStayNull(): void
    {
        $solution = SolutionParser::parse(['id' => self::ID]);
        self::assertNotNull($solution);
        self::assertSame(0, $solution->powNumber);
        foreach (['type', 'x', 'y', 'angle', 'scale', 'taps', 'text', 'input', 'trace', 'click', 'box', 'elapsedMs'] as $field) {
            self::assertNull($solution->{$field}, $field);
        }
    }

    public function testUnknownFieldsAreIgnored(): void
    {
        $solution = SolutionParser::parse(['id' => self::ID, 'evil' => ['deep' => 1], '__proto__' => ['x' => 1]]);
        self::assertNotNull($solution);
    }

    public function testWorkOnHostileInputIsBounded(): void
    {
        $started = hrtime(true);
        // 5 MB text, a 1M-sample trace, 1M taps, a 5 MB id: each is refused without being walked.
        $hostile = [
            ['id' => self::ID, 'text' => str_repeat('x', 5_000_000)],
            ['id' => self::ID, 'text' => str_repeat("\u{1F600}", 1_000_000)],
            ['id' => self::ID, 'trace' => array_fill(0, 1_000_000, ['t' => 0, 'x' => 1, 'y' => 1])],
            ['id' => self::ID, 'taps' => array_fill(0, 1_000_000, ['x' => 1, 'y' => 1])],
            ['id' => str_repeat('a', 5_000_000)],
        ];
        foreach ($hostile as $raw) {
            self::assertNull(SolutionParser::parse($raw));
        }
        self::assertLessThan(1.0, (hrtime(true) - $started) / 1e9, 'parsing hostile input must stay cheap');
    }
}
