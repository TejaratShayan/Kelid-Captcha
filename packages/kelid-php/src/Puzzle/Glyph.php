<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Colouring and drawing of the icon glyphs.
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 */
final class Glyph
{
    private function __construct() {}

    /**
     * A readable icon colour: saturated, mid lightness, never too close to white.
     *
     * @return Rgb
     */
    public static function iconColor(Rng $rng, float|int $hue): array
    {
        $style = $rng->style;

        return Color::hsl(
            $hue + $rng->between(-$style->glyphHueJitter, $style->glyphHueJitter),
            $rng->range($style->glyphSaturation),
            $rng->range($style->glyphLightness),
        );
    }

    /**
     * Draws one glyph with a soft shadow and a white outline, optionally mirrored left-right.
     * Without an explicit style the default profile is used.
     */
    public static function drawIcon(
        Raster $raster,
        Icon $icon,
        float|int $cx,
        float|int $cy,
        float|int $radius,
        float|int $angle,
        bool $mirror = false,
        ?StyleProfile $style = null,
    ): void {
        $style ??= Style::default();
        $frame = [
            'x0' => (int) floor($cx - $radius - 4),
            'y0' => (int) floor($cy - $radius - 4),
            'width' => (int) ceil($radius * 2 + 8),
            'height' => (int) ceil($radius * 2 + 8),
        ];
        $mask = Shapes::iconMask($icon->kind, $cx, $cy, $radius, $angle, $frame, $mirror);
        // Soft shadow, a white outline (the mask blurred and thresholded), then the colour.
        $glyphOutline = (int) $style->glyphOutline;
        $shadow = $style->glyphShadow;
        $raster->paint(
            $mask->blurred(2)->shifted($shadow['dx'], $shadow['dy']),
            [0, 0, 0],
            $shadow['opacity'],
        );
        $outline = $mask
            ->blurred($glyphOutline)
            ->combine($mask, static fn(float $blur, float $base): float => min(1, $blur * 3) * (1 - $base));
        $raster->paint(
            $mask->combine($outline, static fn(float $a, float $b): float => max($a, $b)),
            [255, 255, 255],
            0.95,
        );
        $raster->paint($mask, $icon->color);
    }
}
