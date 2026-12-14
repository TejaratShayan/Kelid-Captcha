<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use Closure;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;
use TejaratShayan\Kelid\Puzzle\CustomPainters;
use TejaratShayan\Kelid\Puzzle\Families;
use TejaratShayan\Kelid\Puzzle\Layout;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Scene;
use TejaratShayan\Kelid\Puzzle\SceneFamily;
use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

final class SceneTest extends TestCase
{
    /** @return iterable<string, array{SceneFamily}> */
    public static function families(): iterable
    {
        foreach (SceneFamily::cases() as $family) {
            yield $family->value => [$family];
        }
    }

    #[DataProvider('families')]
    public function testEveryFamilyPaintsADeterministicPicture(SceneFamily $family): void
    {
        $first = new Raster(96, 64);
        $second = new Raster(96, 64);
        $one = Scene::paintBackground($first, new SeededRng(5), [$family]);
        $two = Scene::paintBackground($second, new SeededRng(5), [$family]);
        self::assertSame($family->value, $one);
        self::assertSame($two, $one);
        self::assertSame($first->data, $second->data);
        self::assertGreaterThan(8, count(array_unique($first->data)), 'not a flat colour');
    }

    public function testPaintersAreRegisteredForAllFamilies(): void
    {
        self::assertCount(18, Families::all());
        foreach (Families::all() as $family) {
            self::assertInstanceOf(Closure::class, Families::painter($family));
        }
        self::assertSame(
            ['landscape', 'skyline', 'water', 'mountains', 'aurora', 'archipelago', 'canyon'],
            array_map(static fn(SceneFamily $f): string => $f->value, Families::structured()),
        );
    }

    public function testPaletteHasTheRequestedSizeAndValidChannels(): void
    {
        $palette = Scene::randomPalette(new SeededRng(3), 7);
        self::assertCount(7, $palette);
        foreach ($palette as $color) {
            foreach ($color as $channel) {
                self::assertGreaterThanOrEqual(0, $channel);
                self::assertLessThanOrEqual(255, $channel);
            }
        }
    }

    public function testCustomPaintersReplaceOrMix(): void
    {
        $paint = static function (Raster $raster): void {
            $raster->fill([1, 2, 3]);
        };
        $replace = new CustomPainters([$paint], true);
        $label = Scene::paintBackground(new Raster(32, 32), new SeededRng(1, Style::default(), $replace));
        self::assertSame('custom', $label);
        $seen = [];
        foreach (range(1, 40) as $seed) {
            $seen[Scene::paintBackground(new Raster(32, 32), new SeededRng($seed, Style::default(), new CustomPainters([$paint], false)))] = true;
        }
        self::assertArrayHasKey('custom', $seen);
        self::assertGreaterThan(1, count($seen));
    }

    public function testScatterKeepsTheGapAndStaysInsideTheArea(): void
    {
        $area = ['left' => 20, 'top' => 20, 'right' => 300, 'bottom' => 160];
        $spots = Layout::scatter(new SeededRng(9), 6, $area, 40);
        self::assertCount(6, $spots);
        foreach ($spots as $i => $a) {
            self::assertGreaterThanOrEqual(20, $a->x);
            self::assertLessThanOrEqual(300, $a->x);
            foreach ($spots as $j => $b) {
                if ($i !== $j) {
                    self::assertGreaterThanOrEqual(40 * 0.82, hypot($a->x - $b->x, $a->y - $b->y));
                }
            }
        }
    }

    public function testScatterThrowsWhenThereIsNoRoom(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('no room for the shapes');
        Layout::scatter(new SeededRng(1), 50, ['left' => 0, 'top' => 0, 'right' => 20, 'bottom' => 20], 100);
    }

    public function testHypotMatchesTheMathDefinition(): void
    {
        self::assertSame(5.0, \TejaratShayan\Kelid\Motion\JsHypot::of(3, 4));
        self::assertSame(0.0, \TejaratShayan\Kelid\Motion\JsHypot::of(0, 0));
        self::assertSame(5.0, \TejaratShayan\Kelid\Motion\JsHypot::of(-3, -4));
        self::assertTrue(is_nan(\TejaratShayan\Kelid\Motion\JsHypot::of(NAN, 1)));
        self::assertSame(INF, \TejaratShayan\Kelid\Motion\JsHypot::of(INF, NAN));
    }
}
