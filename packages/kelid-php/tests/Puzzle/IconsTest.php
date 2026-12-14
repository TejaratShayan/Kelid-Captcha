<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\PromptRegistry;
use TejaratShayan\Kelid\Puzzle\Types\Icons;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

final class IconsTest extends TestCase
{
    public function testGenerateProducesAnAnswerInsideTheScene(): void
    {
        foreach (['en', 'fa'] as $locale) {
            $puzzle = Icons::generate(new SeededRng(11), $locale);
            self::assertSame(PuzzleType::Icons, $puzzle->type);
            self::assertSame(Icons::WIDTH, $puzzle->width);
            self::assertSame(Icons::HEIGHT, $puzzle->height);
            self::assertStringStartsWith("\x89PNG", $puzzle->image);
            self::assertContains($puzzle->count, [3, 4]);
            self::assertSame(['kind', 'targets', 'tolerance'], array_keys($puzzle->answer));
            /** @var list<array{x: int, y: int}> $targets */
            $targets = $puzzle->answer['targets'];
            self::assertCount($puzzle->count ?? 0, $targets);
            foreach ($targets as $target) {
                self::assertGreaterThanOrEqual(26, $target['x']);
                self::assertLessThanOrEqual(Icons::WIDTH - 26, $target['x']);
                self::assertGreaterThanOrEqual(Icons::STRIP + 26, $target['y']);
                self::assertLessThanOrEqual(Icons::HEIGHT - 26, $target['y']);
            }
            self::assertSame(Icons::TOLERANCE, $puzzle->answer['tolerance']);
        }
    }

    public function testSameStreamGivesTheSamePicture(): void
    {
        $a = Icons::generate(new SeededRng(21), 'fa');
        $b = Icons::generate(new SeededRng(21), 'fa');
        self::assertSame($a->image, $b->image);
        self::assertSame($a->answer, $b->answer);
    }

    public function testLegendStaysInsideTheMargins(): void
    {
        $registry = new PromptRegistry();
        foreach (['fa', 'en'] as $locale) {
            foreach ([3, 4] as $count) {
                $legend = Icons::legendLayout($registry, $locale, $count, static fn(float $size): float => $size * 8);
                self::assertGreaterThanOrEqual(14, $legend['fontSize']);
                self::assertLessThanOrEqual(19, $legend['fontSize']);
                self::assertCount($count, $legend['items']);
                foreach ($legend['items'] as $item) {
                    self::assertGreaterThanOrEqual(10, $item['left']);
                    self::assertLessThanOrEqual(Icons::WIDTH - 10, $item['right']);
                }
            }
        }
    }

    public function testRtlLegendRunsLeftwardsFromTheText(): void
    {
        $legend = Icons::legendLayout(new PromptRegistry(), 'fa', 3, static fn(float $size): float => 100.0);
        self::assertGreaterThan($legend['items'][1]['right'], $legend['items'][0]['right']);
        self::assertGreaterThan($legend['items'][0]['right'], $legend['textLeft']);
        $ltr = Icons::legendLayout(new PromptRegistry(), 'en', 3, static fn(float $size): float => 100.0);
        self::assertLessThan($ltr['items'][1]['left'], $ltr['items'][0]['left']);
    }
}
