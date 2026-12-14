<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

/**
 * The solution body of a person who solved a puzzle of a given secret answer, without any motion
 * trace (use it with the motion check switched off). It derives the answer from the answer record,
 * so it works for the real generator as well as for the fake source.
 */
final class AnswerSolutions
{
    private function __construct() {}

    /**
     * @param array<string, mixed> $answer the stored answer of the puzzle
     *
     * @return array<string, mixed>
     */
    public static function fromAnswer(array $answer): array
    {
        /** @var string $kind */
        $kind = $answer['kind'];
        $centre = static fn(array $cell): array => [
            'x' => ($cell['col'] + 0.5) * $answer['tileWidth'],
            'y' => ($cell['row'] + 0.5) * $answer['tileHeight'],
        ];

        return ['type' => $kind] + match ($kind) {
            'slider' => ['x' => $answer['x'], 'y' => $answer['y']],
            'rotate', 'ring' => ['angle' => fmod(360 - $answer['shownAngle'] + 360, 360)],
            'icons', 'pair' => ['taps' => $answer['targets']],
            'swap' => ['taps' => [$centre($answer['a']), $centre($answer['b'])]],
            'gobang' => ['taps' => [$centre($answer['from']), $centre($answer['to'])]],
            'shadow', 'keypath' => ['taps' => [$answer['from'], $answer['to']]],
            'odd' => ['taps' => [$answer['target']]],
            'scale' => ['scale' => $answer['targetScale']],
        };
    }
}
