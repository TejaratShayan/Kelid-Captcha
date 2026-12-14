<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Puzzle\Glyph;
use TejaratShayan\Kelid\Puzzle\Icon;
use TejaratShayan\Kelid\Puzzle\IconKind;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\RotateScenes;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

final class GlyphTest extends TestCase
{
    public function testIconColorIsSaturatedAndBounded(): void
    {
        $rng = new SeededRng(3);
        for ($index = 0; $index < 20; ++$index) {
            $color = Glyph::iconColor($rng, $index * 18);
            foreach ($color as $channel) {
                self::assertGreaterThanOrEqual(0, $channel);
                self::assertLessThanOrEqual(255, $channel);
            }
            self::assertLessThan(255, max($color));
        }
    }

    public function testDrawIconPaintsTheColourAtTheCentreAndLeavesFarPixelsAlone(): void
    {
        $raster = new Raster(80, 80);
        $raster->fill([10, 20, 30]);
        Glyph::drawIcon($raster, new Icon(IconKind::Hexagon, [200, 40, 60]), 40, 40, 20, 0);
        self::assertSame([200, 40, 60], $raster->pixel(40, 40));
        self::assertSame([10, 20, 30], $raster->pixel(2, 2));
    }

    public function testMirrorOfAHandedGlyphChangesThePicture(): void
    {
        $a = new Raster(80, 80);
        $b = new Raster(80, 80);
        $icon = new Icon(IconKind::Key, [200, 40, 60]);
        Glyph::drawIcon($a, $icon, 40, 40, 24, 0.3, false);
        Glyph::drawIcon($b, $icon, 40, 40, 24, 0.3, true);
        self::assertNotSame($a->data, $b->data);
    }

    public function testRotateScenesAreEightDeterministicPictures(): void
    {
        $scenes = RotateScenes::all();
        self::assertCount(8, $scenes);
        $seen = [];
        foreach ($scenes as $scene) {
            $a = new Raster(96, 96);
            $b = new Raster(96, 96);
            $scene($a, new SeededRng(4));
            $scene($b, new SeededRng(4));
            self::assertSame($a->data, $b->data);
            $seen[hash('sha256', implode(',', $a->data))] = true;
        }
        self::assertCount(8, $seen);
    }
}
