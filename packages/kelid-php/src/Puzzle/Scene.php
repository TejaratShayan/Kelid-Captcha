<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * The textured background of a puzzle: a random picture family, smooth clouds, crossing lines and
 * grain.
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 */
final class Scene
{
    private function __construct() {}

    /**
     * A random harmonious palette: a base hue with neighbours, varied lightness.
     *
     * @return list<Rgb>
     */
    public static function randomPalette(Rng $rng, int $size): array
    {
        $style = $rng->style;
        $base = $style->hueShift + 360 * ($rng->float() ** $style->hueGamma);
        $spread = $rng->range($style->paletteSpread);
        $palette = [];
        for ($index = 0; $index < $size; ++$index) {
            $palette[] = Color::hsl(
                $base + $rng->between(-$spread, $spread),
                $rng->range($style->paletteSaturation),
                $rng->range($style->paletteLightness),
            );
        }

        return $palette;
    }

    /**
     * Paints a busy background (a random picture family, clouds, lines, grain). Dithering to the
     * palette happens later, so the final noise also hides gradient edges. Returns the family that
     * was drawn (`SceneFamily` value) or `'custom'`.
     *
     * @param list<SceneFamily>|null $families
     */
    public static function paintBackground(Raster $raster, Rng $rng, ?array $families = null): string
    {
        $families ??= SceneFamily::cases();
        $palette = self::randomPalette($rng, 7);
        $style = $rng->style;
        $custom = $rng->customPainters;
        $extras = $custom === null ? [] : $custom->painters;
        if ($extras !== [] && $custom->replacePainters) {
            $rng->pick($extras)($raster, $rng, $palette);
            $family = 'custom';
        } elseif ($extras !== [] && $rng->chance(count($extras) / (count($families) + count($extras)))) {
            $rng->pick($extras)($raster, $rng, $palette);
            $family = 'custom';
        } else {
            $picked = $rng->weighted($families, static fn(SceneFamily $candidate): float|int => $style->familyWeights[$candidate->value] ?? 1);
            Families::painter($picked)($raster, $rng, $palette);
            $family = $picked->value;
        }
        $raster->addClouds($rng, $rng->range($style->cloudAmplitude), $rng->range($style->cloudCell));
        $lines = $rng->int($style->lineCount[0], $style->lineCount[1]);
        for ($index = 0; $index < $lines; ++$index) {
            Draw::line(
                $raster,
                new Point($rng->between(-10, $raster->width), $rng->between(0, $raster->height)),
                new Point($rng->between(0, $raster->width + 10), $rng->between(0, $raster->height)),
                $rng->range($style->lineWidth),
                $rng->chance(0.5) ? [255, 255, 255] : [20, 20, 30],
                $rng->range($style->lineOpacity),
            );
        }
        $raster->addGrain($rng->pixelNoise(), $rng->range($style->grain));

        return $family;
    }
}
