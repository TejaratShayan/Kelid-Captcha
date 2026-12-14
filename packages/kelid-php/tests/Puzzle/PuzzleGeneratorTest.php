<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use InvalidArgumentException;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\PuzzleGenerator;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Types\Odd;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

final class PuzzleGeneratorTest extends TestCase
{
    public function testDispatchesEveryTypeToItsGenerator(): void
    {
        $generator = new PuzzleGenerator();
        foreach ([PuzzleType::Odd, PuzzleType::Rotate, PuzzleType::Keypath] as $type) {
            $puzzle = $generator->generateWith($type, new SeededRng(5));
            self::assertSame($type, $puzzle->type);
        }
    }

    public function testGenerateUsesAFreshRandomSource(): void
    {
        $generator = new PuzzleGenerator();

        self::assertNotSame(
            $generator->generate(PuzzleType::Odd)->image,
            $generator->generate(PuzzleType::Odd)->image,
        );
    }

    public function testACustomRendererReplacesTheBuiltInOneAndReceivesTheLocale(): void
    {
        $seen = [];
        $custom = Odd::generate(new SeededRng(1));
        $generator = new PuzzleGenerator(
            locale: 'fa',
            renderers: ['odd' => static function (Rng $rng, string $locale) use (&$seen, $custom): GeneratedPuzzle {
                $seen[] = $locale;

                return $custom;
            }],
        );

        self::assertSame($custom, $generator->generate(PuzzleType::Odd));
        self::assertSame(['fa'], $seen);
        self::assertSame(PuzzleType::Rotate, $generator->generateWith(PuzzleType::Rotate, new SeededRng(2))->type);
    }

    public function testCustomPaintersReachTheBackgroundOfEveryPuzzle(): void
    {
        $calls = 0;
        $generator = new PuzzleGenerator(
            painters: [static function (Raster $raster, Rng $rng, array $palette) use (&$calls): void {
                ++$calls;
                $raster->fill([10, 20, 30]);
            }],
            replacePainters: true,
        );

        $generator->generate(PuzzleType::Odd);

        self::assertSame(1, $calls);
    }

    public function testRejectsAnUnknownRendererTypeAndAnEmptyLocale(): void
    {
        $this->expectException(InvalidArgumentException::class);
        new PuzzleGenerator(renderers: ['nope' => static fn(Rng $rng, string $locale): GeneratedPuzzle => Odd::generate($rng)]);
    }

    public function testRejectsAnEmptyLocale(): void
    {
        $this->expectException(InvalidArgumentException::class);
        new PuzzleGenerator(locale: '');
    }
}
