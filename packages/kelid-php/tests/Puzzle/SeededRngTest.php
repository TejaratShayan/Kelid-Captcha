<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Tests\Support\PuzzleFixture;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

/** The seeded generator behind every golden vector is the same stream in Node and PHP. */
final class SeededRngTest extends TestCase
{
    public function testFloatAndPixelNoiseStreamsMatchNode(): void
    {
        foreach (PuzzleFixture::section('seededRng') as $vector) {
            /** @var array{seed: int, floats: list<float|int>, pixelNoise: list<float|int>} $vector */
            $rng = new SeededRng($vector['seed'], Style::default());
            foreach ($vector['floats'] as $index => $expected) {
                self::assertSame((float) $expected, $rng->float(), "seed {$vector['seed']} float #$index");
            }
            $noise = (new SeededRng($vector['seed'], Style::default()))->pixelNoise();
            foreach ($vector['pixelNoise'] as $index => $expected) {
                self::assertSame((float) $expected, $noise(), "seed {$vector['seed']} noise #$index");
            }
        }
    }
}
