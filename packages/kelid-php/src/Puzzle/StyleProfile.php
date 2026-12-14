<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use InvalidArgumentException;

/**
 * The look of one installation. Every number is drawn once per style secret (see
 * {@see Style::derive()}) inside the bounds of {@see Style::bounds()}, so two deployments produce
 * pictures with different statistics (colour distribution, scene mix, grain, dithering, glyph set
 * and outline) while every puzzle stays equally readable for a person. The profile never changes
 * what a puzzle asks, how it is judged or how random its layout is.
 *
 * A range is an inclusive `[low, high]` pair.
 */
final readonly class StyleProfile
{
    /**
     * @param float|int                        $hueShift          rotation (degrees) of the palette hue distribution
     * @param float|int                        $hueGamma          skew of the base hue distribution (1 = uniform)
     * @param array{float|int, float|int}      $paletteSpread     half-width (degrees) of the palette around its base hue
     * @param array{float|int, float|int}      $paletteSaturation
     * @param array{float|int, float|int}      $paletteLightness
     * @param array<string, float|int>         $familyWeights     relative frequency per {@see SceneFamily} value (all stay possible)
     * @param array{float|int, float|int}      $cloudAmplitude
     * @param array{float|int, float|int}      $cloudCell
     * @param array{int, int}                  $lineCount
     * @param array{float|int, float|int}      $lineWidth
     * @param array{float|int, float|int}      $lineOpacity
     * @param array{float|int, float|int}      $grain             per-pixel grain amplitude of the scene (levels)
     * @param int                              $ditherPhase       offset into the 4x4 ordered-dither matrix (0..15)
     * @param array{float|int, float|int}      $glyphSaturation
     * @param array{float|int, float|int}      $glyphLightness
     * @param float|int                        $glyphHueJitter    hue jitter (degrees) between glyph colours of one set
     * @param int                              $glyphOutline      blur radius (whole pixels, 1-2) of the white glyph outline
     * @param array{dx: int, dy: int, opacity: float|int} $glyphShadow offset (whole pixels) and opacity of the drop shadow
     * @param list<IconKind>                   $droppedGlyphs     glyph kinds this installation never draws
     * @param float|int                        $decoyVariation    scales how far decoys deviate from the true shape (1 = default)
     */
    public function __construct(
        public float|int $hueShift,
        public float|int $hueGamma,
        public array $paletteSpread,
        public array $paletteSaturation,
        public array $paletteLightness,
        public array $familyWeights,
        public array $cloudAmplitude,
        public array $cloudCell,
        public array $lineCount,
        public array $lineWidth,
        public array $lineOpacity,
        public array $grain,
        public int $ditherPhase,
        public array $glyphSaturation,
        public array $glyphLightness,
        public float|int $glyphHueJitter,
        public int $glyphOutline,
        public array $glyphShadow,
        public array $droppedGlyphs,
        public float|int $decoyVariation,
    ) {
        foreach ([
            'hueShift' => $hueShift,
            'hueGamma' => $hueGamma,
            'glyphHueJitter' => $glyphHueJitter,
            'decoyVariation' => $decoyVariation,
            'glyphShadow.opacity' => $glyphShadow['opacity'],
        ] as $name => $value) {
            self::finite($name, $value);
        }
        foreach ([
            'paletteSpread' => $paletteSpread,
            'paletteSaturation' => $paletteSaturation,
            'paletteLightness' => $paletteLightness,
            'cloudAmplitude' => $cloudAmplitude,
            'cloudCell' => $cloudCell,
            'lineCount' => $lineCount,
            'lineWidth' => $lineWidth,
            'lineOpacity' => $lineOpacity,
            'grain' => $grain,
            'glyphSaturation' => $glyphSaturation,
            'glyphLightness' => $glyphLightness,
        ] as $name => $range) {
            self::finite($name, $range[0]);
            self::finite($name, $range[1]);
            if ($range[0] > $range[1]) {
                throw new InvalidArgumentException(sprintf('Style range "%s" must be ordered low to high.', $name));
            }
        }
        if ($ditherPhase < 0 || $ditherPhase > 15) {
            throw new InvalidArgumentException('Style ditherPhase must be 0..15.');
        }
        if ($glyphOutline < 1) {
            throw new InvalidArgumentException('Style glyphOutline must be at least 1.');
        }
        if ($cloudCell[0] <= 0) {
            throw new InvalidArgumentException('Style cloudCell must be positive.');
        }
        foreach ($familyWeights as $family => $weight) {
            if (SceneFamily::tryFrom((string) $family) === null) {
                throw new InvalidArgumentException('Style familyWeights has an unknown scene family.');
            }
            self::finite('familyWeights', $weight);
            if ($weight < 0) {
                throw new InvalidArgumentException('Style familyWeights must not be negative.');
            }
        }
    }

    private static function finite(string $name, float|int $value): void
    {
        if (is_float($value) && !is_finite($value)) {
            throw new InvalidArgumentException(sprintf('Style value "%s" must be finite.', $name));
        }
    }

    /**
     * The profile as a plain array in the key order of the reference implementation (diagnostics,
     * golden vectors).
     *
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'hueShift' => $this->hueShift,
            'hueGamma' => $this->hueGamma,
            'paletteSpread' => $this->paletteSpread,
            'paletteSaturation' => $this->paletteSaturation,
            'paletteLightness' => $this->paletteLightness,
            'familyWeights' => $this->familyWeights,
            'cloudAmplitude' => $this->cloudAmplitude,
            'cloudCell' => $this->cloudCell,
            'lineCount' => $this->lineCount,
            'lineWidth' => $this->lineWidth,
            'lineOpacity' => $this->lineOpacity,
            'grain' => $this->grain,
            'ditherPhase' => $this->ditherPhase,
            'glyphSaturation' => $this->glyphSaturation,
            'glyphLightness' => $this->glyphLightness,
            'glyphHueJitter' => $this->glyphHueJitter,
            'glyphOutline' => $this->glyphOutline,
            'glyphShadow' => $this->glyphShadow,
            'droppedGlyphs' => array_map(static fn(IconKind $kind): string => $kind->value, $this->droppedGlyphs),
            'decoyVariation' => $this->decoyVariation,
        ];
    }
}
