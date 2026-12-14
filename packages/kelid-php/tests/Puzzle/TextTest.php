<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use Closure;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Puzzle\PromptRegistry;
use TejaratShayan\Kelid\Puzzle\PromptSpec;
use TejaratShayan\Kelid\Puzzle\Text;

final class TextTest extends TestCase
{
    private static function identity(): Closure
    {
        return static fn(float $x, float $y): Point => new Point($x, $y);
    }

    public function testShapingPicksContextualFormsInVisualOrder(): void
    {
        // A single letter is isolated; passes through unshaped characters (space, digits).
        self::assertSame([0xFE8F], Text::shapePersian('ب'));
        self::assertSame([0x20, 0xFE8F], Text::shapePersian('ب '));
        // "بت": beh initial, teh final; the result is reversed into visual (left to right) order.
        self::assertSame([0xFE96, 0xFE91], Text::shapePersian('بت'));
        // Non-joining letters (ر) never connect to the next one: beh initial, reh final.
        self::assertSame([0xFEAE, 0xFE91], Text::shapePersian("بر"));
        self::assertSame([0xFE8F, 0xFEAD], Text::shapePersian("رب"));
    }

    public function testLayoutOfLatinTextAdvancesAndProducesContours(): void
    {
        $registry = new PromptRegistry();
        $layout = Text::layout($registry, 'Tap', 0, 0, 20, self::identity());
        self::assertGreaterThan(20.0, $layout['width']);
        self::assertNotSame([], $layout['contours']);
        $wider = Text::layout($registry, 'Tap in order', 0, 0, 20, self::identity());
        self::assertGreaterThan($layout['width'], $wider['width']);
    }

    public function testLayoutScalesWithSizeAndMovesWithOrigin(): void
    {
        $registry = new PromptRegistry();
        $small = Text::layout($registry, 'Tap', 0, 0, 10, self::identity());
        $big = Text::layout($registry, 'Tap', 0, 0, 20, self::identity());
        self::assertEqualsWithDelta($small['width'] * 2, $big['width'], 1e-9);
        $moved = Text::layout($registry, 'Tap', 5, 7, 10, self::identity());
        self::assertEqualsWithDelta($small['contours'][0][0]->x + 5, $moved['contours'][0][0]->x, 1e-9);
        self::assertEqualsWithDelta($small['contours'][0][0]->y + 7, $moved['contours'][0][0]->y, 1e-9);
    }

    public function testPersianPromptUsesTheBuiltInGlyphs(): void
    {
        $registry = new PromptRegistry();
        $layout = Text::layout($registry, $registry->resolve('fa')->text, 0, 0, 19, self::identity());
        self::assertNotSame([], $layout['contours']);
        self::assertGreaterThan(50.0, $layout['width']);
    }

    public function testRegistryResolvesLocales(): void
    {
        $registry = new PromptRegistry();
        self::assertSame('Tap in order', $registry->resolve('en')->text);
        self::assertSame('Tap in order', $registry->resolve('de-AT')->text);
        self::assertTrue($registry->resolve('fa-IR')->rtl);
        self::assertFalse($registry->resolve('EN')->rtl);

        $registry->registerLocale(' De ', ['text' => 'Der Reihe nach', 'digits' => ['1', '2', '3', '4']]);
        self::assertSame('Der Reihe nach', $registry->resolve('de-AT')->text);
        self::assertSame('Der Reihe nach', $registry->resolve('de')->text);
        // Blank codes are ignored and the registry of another instance is untouched.
        $registry->registerLocale('  ', ['text' => 'x', 'digits' => ['1', '2', '3', '4']]);
        self::assertSame('Tap in order', $registry->resolve('')->text);
        self::assertSame('Tap in order', (new PromptRegistry())->resolve('de')->text);
    }

    public function testRegisteredGlyphsOverrideAndAreInstanceLocal(): void
    {
        $registry = new PromptRegistry();
        $registry->registerGlyphs([0x41 => ['a' => 0.5, 'c' => [[0, 0, 1, 0, 1, -1]]]]);
        $layout = Text::layout($registry, 'A', 0, 0, 10, self::identity());
        self::assertEqualsWithDelta(5.0, $layout['width'], 1e-9);
        self::assertCount(3, $layout['contours'][0]);
        $other = Text::layout(new PromptRegistry(), 'A', 0, 0, 10, self::identity());
        self::assertNotEquals(5.0, $other['width']);
    }

    public function testPromptSpecNeedsFourDigits(): void
    {
        $this->expectException(InvalidArgumentException::class);
        new PromptSpec('x', ['1', '2']);
    }
}
