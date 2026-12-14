<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Types;

use Closure;
use RuntimeException;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Motion\JsHypot;
use TejaratShayan\Kelid\Puzzle\Color;
use TejaratShayan\Kelid\Puzzle\Draw;
use TejaratShayan\Kelid\Puzzle\Fdlibm;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Glyph;
use TejaratShayan\Kelid\Puzzle\Icon;
use TejaratShayan\Kelid\Puzzle\IconKind;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Puzzle\PromptRegistry;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Scene;
use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Puzzle\Text;

/**
 * Ordered icon click: a prompt strip (text and the icons to tap, numbered, all rasterised into the
 * picture) above a busy scene that contains the targets among decoys. The expected taps are the
 * target centres in order. Targets and decoys all have different shapes, so the order never
 * depends on colour alone.
 *
 * @phpstan-type LegendItem array{digitX: float|int, iconX: float|int, left: float|int, right: float|int}
 */
final class Icons
{
    public const WIDTH = 340;
    public const HEIGHT = 210;
    /** Height of the prompt strip at the top; the tappable scene is below it. */
    public const STRIP = 46;
    /** Accepted distance between a tap and the icon centre, in image pixels. */
    public const TOLERANCE = 17;

    /** Legend geometry: margin from the picture edge, width of one numbered icon, smallest gap. */
    private const LEGEND_MARGIN = 10;
    private const LEGEND_ITEM = 48;
    private const LEGEND_MIN_GAP = 4;
    private const LEGEND_MAX_GAP = 9;
    private const LEGEND_TEXT_GAP = 8;

    private function __construct() {}

    /**
     * Places the prompt text and the numbered icons in the strip so everything stays inside the
     * margins: the text shrinks (down to 14) if it does not fit next to all the items, and the gap
     * between items is clamped to 0..9. Right-to-left: text at the right, items leftwards; left to
     * right mirrored.
     *
     * @param Closure(float): float $textWidth width of the prompt at a font size
     *
     * @return array{fontSize: float|int, textLeft: float|int, items: list<LegendItem>}
     */
    public static function legendLayout(PromptRegistry $registry, string $locale, int $count, Closure $textWidth): array
    {
        $rtl = $registry->resolve($locale)->rtl;
        $room = self::WIDTH - 2 * self::LEGEND_MARGIN - self::LEGEND_TEXT_GAP - $count * self::LEGEND_ITEM;
        $fontSize = 19.0;
        while ($fontSize > 14 && $textWidth($fontSize) + ($count - 1) * self::LEGEND_MIN_GAP > $room) {
            $fontSize -= 0.5;
        }
        $width = $textWidth($fontSize);
        $gap = min(self::LEGEND_MAX_GAP, max(0, ($room - $width) / max(1, $count - 1)));
        $textLeft = $rtl ? self::WIDTH - self::LEGEND_MARGIN - $width : self::LEGEND_MARGIN;
        $cursor = $rtl ? $textLeft - self::LEGEND_TEXT_GAP : $textLeft + $width + self::LEGEND_TEXT_GAP;
        $items = [];
        for ($index = 0; $index < $count; ++$index) {
            if ($rtl) {
                $items[] = [
                    'digitX' => $cursor - 12,
                    'iconX' => $cursor - 31,
                    'left' => $cursor - self::LEGEND_ITEM,
                    'right' => $cursor,
                ];
                $cursor -= self::LEGEND_ITEM + $gap;
            } else {
                $items[] = [
                    'digitX' => $cursor,
                    'iconX' => $cursor + 31,
                    'left' => $cursor,
                    'right' => $cursor + self::LEGEND_ITEM,
                ];
                $cursor += self::LEGEND_ITEM + $gap;
            }
        }

        return ['fontSize' => $fontSize, 'textLeft' => $textLeft, 'items' => $items];
    }

    /**
     * @param string              $locale   `en`, `fa` or any locale registered in `$registry` (unknown ones fall back to `en`)
     * @param PromptRegistry|null $registry the prompt languages and glyphs (the built-in ones when omitted)
     */
    public static function generate(Rng $rng, string $locale = 'fa', ?PromptRegistry $registry = null): GeneratedPuzzle
    {
        $registry ??= new PromptRegistry();
        $prompt = $registry->resolve($locale);
        $promptText = $prompt->text;
        $digits = $prompt->digits;
        $image = new Raster(self::WIDTH, self::HEIGHT);
        Scene::paintBackground($image, $rng);
        // The prompt strip: a calm light panel.
        $stripBase = Color::hsl($rng->between(0, 360), 0.25, 0.94);
        Draw::polygons(
            $image,
            [[
                new Point(0, 0),
                new Point(self::WIDTH, 0),
                new Point(self::WIDTH, self::STRIP),
                new Point(0, self::STRIP),
            ]],
            $stripBase,
        );
        $image->addGrain($rng->pixelNoise(), 4);

        $count = $rng->int(3, 4);
        $kinds = $rng->shuffle(Style::allowedGlyphs($rng->style, IconKind::cases()));
        $hue = $rng->between(0, 360);
        $targets = [];
        foreach (array_slice($kinds, 0, $count) as $index => $kind) {
            $targets[] = new Icon($kind, Glyph::iconColor($rng, $hue + $index * (360 / $count)));
        }
        $decoys = [];
        foreach (array_slice($kinds, $count, $rng->int(3, 4)) as $kind) {
            $decoys[] = new Icon($kind, Glyph::iconColor($rng, $rng->between(0, 360)));
        }

        // Right-to-left prompts read from the text at the right edge, then the numbered icons
        // leftwards; left-to-right ones the other way round.
        $textColor = [28, 36, 60];
        $legend = self::legendLayout(
            $registry,
            $locale,
            $count,
            static fn(float $size): float => Text::layout(
                $registry,
                $promptText,
                0,
                0,
                $size,
                static fn(float $x, float $y): Point => new Point($x, $y),
            )['width'],
        );
        $text = Text::layout($registry, $promptText, $legend['textLeft'], 29, $legend['fontSize'], self::textWarp($rng));
        Draw::polygons($image, $text['contours'], $textColor);
        foreach ($targets as $index => $icon) {
            $slot = $legend['items'][$index];
            // The number comes first in reading order, then the icon it stands for.
            $digit = Text::layout($registry, $digits[$index], $slot['digitX'], 31, 17, self::textWarp($rng));
            Glyph::drawIcon($image, $icon, $slot['iconX'], self::STRIP / 2, 12, 0, false, $rng->style);
            Draw::polygons($image, $digit['contours'], $textColor);
        }

        // The scene: targets and decoys at random non-overlapping places.
        /** @var list<array{x: float, y: float}> $placed */
        $placed = [];
        $place = static function () use ($rng, &$placed): array {
            for ($attempt = 0; $attempt < 200; ++$attempt) {
                $candidate = [
                    'x' => $rng->between(26, self::WIDTH - 26),
                    'y' => $rng->between(self::STRIP + 26, self::HEIGHT - 26),
                ];
                $free = true;
                foreach ($placed as $other) {
                    if (!(JsHypot::of($other['x'] - $candidate['x'], $other['y'] - $candidate['y']) > 50)) {
                        $free = false;
                        break;
                    }
                }
                if ($free) {
                    $placed[] = $candidate;

                    return $candidate;
                }
            }
            throw new RuntimeException('no room for the icons');
        };
        $targetSpots = array_map(static fn(Icon $icon): array => $place(), $targets);
        $decoySpots = array_map(static fn(Icon $icon): array => $place(), $decoys);
        // Lines behind the icons; a few more in front (low opacity) break up clean segmentation.
        for ($index = 0; $index < 4; ++$index) {
            Draw::line(
                $image,
                new Point($rng->between(0, self::WIDTH), $rng->between(self::STRIP, self::HEIGHT)),
                new Point($rng->between(0, self::WIDTH), $rng->between(self::STRIP, self::HEIGHT)),
                $rng->between(1.5, 3),
                Color::hsl($rng->between(0, 360), 0.6, 0.5),
                0.5,
            );
        }
        $radius = static fn(): float => $rng->between(15, 18.5);
        foreach ($decoys as $index => $icon) {
            $spot = $decoySpots[$index];
            Glyph::drawIcon($image, $icon, $spot['x'], $spot['y'], $radius(), $rng->between(-0.7, 0.7), false, $rng->style);
        }
        foreach ($targets as $index => $icon) {
            $spot = $targetSpots[$index];
            Glyph::drawIcon($image, $icon, $spot['x'], $spot['y'], $radius(), $rng->between(-0.7, 0.7), false, $rng->style);
        }
        for ($index = 0; $index < 3; ++$index) {
            Draw::line(
                $image,
                new Point($rng->between(0, self::WIDTH), $rng->between(self::STRIP, self::HEIGHT)),
                new Point($rng->between(0, self::WIDTH), $rng->between(self::STRIP, self::HEIGHT)),
                $rng->between(0.8, 1.6),
                [255, 255, 255],
                0.3,
            );
        }

        Png::snapToPalette($image, true, $rng->style->ditherPhase);

        return new GeneratedPuzzle(
            type: PuzzleType::Icons,
            image: Png::encodeIndexed($image),
            width: self::WIDTH,
            height: self::HEIGHT,
            answer: [
                'kind' => 'icons',
                'targets' => array_map(
                    static fn(array $spot): array => ['x' => Num::round($spot['x']), 'y' => Num::round($spot['y'])],
                    $targetSpots,
                ),
                'tolerance' => self::TOLERANCE,
            ],
            count: $count,
        );
    }

    /**
     * Warp used on the prompt text: smooth, small, different every time.
     *
     * @return Closure(float, float): Point
     */
    private static function textWarp(Rng $rng): Closure
    {
        $ax = $rng->between(0.4, 1.0);
        $ay = $rng->between(0.4, 1.0);
        $fx = $rng->between(0.08, 0.16);
        $fy = $rng->between(0.08, 0.16);
        $px = $rng->between(0, M_PI * 2);
        $py = $rng->between(0, M_PI * 2);

        return static fn(float $x, float $y): Point => new Point(
            $x + $ax * Fdlibm::sin($y * $fy + $px),
            $y + $ay * Fdlibm::sin($x * $fx + $py),
        );
    }
}
