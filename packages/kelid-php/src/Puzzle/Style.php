<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use InvalidArgumentException;

/**
 * Derivation of the installation look ({@see StyleProfile}) from a style secret, its bounds and the
 * neutral default.
 *
 * @phpstan-type Range array{float|int, float|int}
 */
final class Style
{
    /** Hard limits of every derived value: the "human-friendly" envelope the tests enforce. */
    private const BOUNDS = [
        'hueGamma' => [0.8, 1.3],
        'paletteSpread' => [20, 95],
        'paletteSaturation' => [0.3, 0.9],
        'paletteLightness' => [0.28, 0.78],
        'familyWeight' => [0.5, 1.6],
        'cloudAmplitude' => [8, 28],
        'cloudCell' => [8, 32],
        'lineCount' => [3, 9],
        'lineWidth' => [0.7, 2.6],
        'lineOpacity' => [0.12, 0.45],
        'grain' => [5, 13],
        'glyphSaturation' => [0.6, 0.98],
        'glyphLightness' => [0.38, 0.54],
        'glyphHueJitter' => [6, 10],
        'glyphOutline' => [1, 2],
        'glyphShadowDx' => [0, 2],
        'glyphShadowDy' => [1, 3],
        'glyphShadowOpacity' => [0.35, 0.55],
        'droppedGlyphs' => [0, 3],
        'decoyVariation' => [0.92, 1.08],
        // At least this many glyphs always remain.
        'minGlyphs' => 24,
    ];

    private function __construct() {}

    /**
     * The hard limits of every derived value (`minGlyphs` is a plain int, all others `[low, high]`).
     *
     * @return array<string, array{float|int, float|int}|int>
     */
    public static function bounds(): array
    {
        return self::BOUNDS;
    }

    /** The neutral profile: the look of the unmodified generator (also used by tests). */
    public static function default(): StyleProfile
    {
        $weights = [];
        foreach (SceneFamily::cases() as $family) {
            $weights[$family->value] = 1;
        }

        return new StyleProfile(
            hueShift: 0,
            hueGamma: 1,
            paletteSpread: [25, 90],
            paletteSaturation: [0.35, 0.85],
            paletteLightness: [0.3, 0.75],
            familyWeights: $weights,
            cloudAmplitude: [10, 26],
            cloudCell: [10, 30],
            lineCount: [4, 8],
            lineWidth: [0.8, 2.4],
            lineOpacity: [0.15, 0.4],
            grain: [6, 12],
            ditherPhase: 0,
            glyphSaturation: [0.65, 0.95],
            glyphLightness: [0.4, 0.52],
            glyphHueJitter: 8,
            glyphOutline: 1,
            glyphShadow: ['dx' => 1, 'dy' => 2, 'opacity' => 0.45],
            droppedGlyphs: [],
            decoyVariation: 1,
        );
    }

    /**
     * The default style secret of an installation: derived from the main secret with HKDF, so one
     * secret is enough and a leaked style secret does not reveal the signing key.
     */
    public static function defaultStyleSecret(string $secret): string
    {
        if ($secret === '') {
            throw new InvalidArgumentException('The secret must not be empty.');
        }

        return bin2hex(hash_hkdf('sha256', $secret, 32, 'kelid/style-secret/v1', ''));
    }

    /** Draws the style of an installation from its style secret (pure: same secret, same style). */
    public static function derive(string $styleSecret): StyleProfile
    {
        $stream = new SecretStream($styleSecret);
        $bounds = self::BOUNDS;
        $base = self::default();

        $familyWeights = [];
        foreach (SceneFamily::cases() as $family) {
            $familyWeights[$family->value] = $stream->between($bounds['familyWeight'][0], $bounds['familyWeight'][1]);
        }

        $kinds = IconKind::cases();
        $dropped = [];
        $dropCount = (int) floor($stream->between(0, $bounds['droppedGlyphs'][1] + 1));
        while (count($dropped) < $dropCount && count($kinds) - count($dropped) > $bounds['minGlyphs']) {
            $kind = $kinds[(int) floor($stream->float() * count($kinds))];
            $dropped[$kind->value] = $kind;
        }

        $hueShift = $stream->between(0, 360);
        $hueGamma = $stream->between($bounds['hueGamma'][0], $bounds['hueGamma'][1]);
        $paletteSpread = self::shaped(self::pairRange($stream, $base->paletteSpread, $bounds['paletteSpread'], 12), 40, $bounds['paletteSpread']);
        $paletteSaturation = self::shaped(self::pairRange($stream, $base->paletteSaturation, $bounds['paletteSaturation'], 0.08), 0.35, $bounds['paletteSaturation']);
        $paletteLightness = self::shaped(self::pairRange($stream, $base->paletteLightness, $bounds['paletteLightness'], 0.06), 0.3, $bounds['paletteLightness']);
        $cloudAmplitude = self::shaped(self::pairRange($stream, $base->cloudAmplitude, $bounds['cloudAmplitude'], 3), 8, $bounds['cloudAmplitude']);
        $cloudCell = self::shaped(self::pairRange($stream, $base->cloudCell, $bounds['cloudCell'], 4), 12, $bounds['cloudCell']);
        $lineLow = Num::round(self::clamp($base->lineCount[0] + $stream->between(-1, 1), $bounds['lineCount']));
        $lineHigh = Num::round(self::clamp($base->lineCount[1] + $stream->between(-1, 1), $bounds['lineCount']));
        $lineCount = $lineLow <= $lineHigh ? [$lineLow, $lineHigh] : [$lineHigh, $lineLow];
        $lineWidth = self::shaped(self::pairRange($stream, $base->lineWidth, $bounds['lineWidth'], 0.25), 0.8, $bounds['lineWidth']);
        $lineOpacity = self::shaped(self::pairRange($stream, $base->lineOpacity, $bounds['lineOpacity'], 0.05), 0.12, $bounds['lineOpacity']);
        $grain = self::shaped(self::pairRange($stream, $base->grain, $bounds['grain'], 1.5), 4, $bounds['grain']);
        $ditherPhase = (int) floor($stream->between(0, 16));
        $glyphSaturation = self::shaped(self::pairRange($stream, $base->glyphSaturation, $bounds['glyphSaturation'], 0.05), 0.2, $bounds['glyphSaturation']);
        $glyphLightness = self::shaped(self::pairRange($stream, $base->glyphLightness, $bounds['glyphLightness'], 0.03), 0.1, $bounds['glyphLightness']);
        $glyphHueJitter = $stream->between($bounds['glyphHueJitter'][0], $bounds['glyphHueJitter'][1]);
        $glyphOutline = $stream->float() < 0.7 ? 1 : 2;
        $shadowDx = (int) floor($stream->between($bounds['glyphShadowDx'][0], $bounds['glyphShadowDx'][1] + 1));
        $shadowDy = (int) floor($stream->between($bounds['glyphShadowDy'][0], $bounds['glyphShadowDy'][1] + 1));
        $shadowOpacity = $stream->between($bounds['glyphShadowOpacity'][0], $bounds['glyphShadowOpacity'][1]);
        $decoyVariation = $stream->between($bounds['decoyVariation'][0], $bounds['decoyVariation'][1]);

        return new StyleProfile(
            hueShift: $hueShift,
            hueGamma: $hueGamma,
            paletteSpread: $paletteSpread,
            paletteSaturation: $paletteSaturation,
            paletteLightness: $paletteLightness,
            familyWeights: $familyWeights,
            cloudAmplitude: $cloudAmplitude,
            cloudCell: $cloudCell,
            lineCount: $lineCount,
            lineWidth: $lineWidth,
            lineOpacity: $lineOpacity,
            grain: $grain,
            ditherPhase: $ditherPhase,
            glyphSaturation: $glyphSaturation,
            glyphLightness: $glyphLightness,
            glyphHueJitter: $glyphHueJitter,
            glyphOutline: $glyphOutline,
            glyphShadow: ['dx' => $shadowDx, 'dy' => $shadowDy, 'opacity' => $shadowOpacity],
            droppedGlyphs: array_values($dropped),
            decoyVariation: $decoyVariation,
        );
    }

    /**
     * The glyph kinds of `$kinds` this style draws (never fewer than `$minKeep` of them).
     *
     * @param list<IconKind> $kinds
     *
     * @return list<IconKind>
     */
    public static function allowedGlyphs(StyleProfile $style, array $kinds, int $minKeep = 8): array
    {
        $kept = array_values(array_filter(
            $kinds,
            static fn(IconKind $kind): bool => !in_array($kind, $style->droppedGlyphs, true),
        ));

        return count($kept) >= $minKeep ? $kept : $kinds;
    }

    /**
     * A range moved by up to `$spread` at both ends (drawn low then high), clamped to `$limit`.
     *
     * @param array{float|int, float|int} $range
     * @param array{float|int, float|int} $limit
     *
     * @return array{float|int, float|int}
     */
    private static function pairRange(SecretStream $stream, array $range, array $limit, float|int $spread): array
    {
        $low = self::clamp($range[0] + $stream->between(-$spread, $spread), $limit);
        $high = self::clamp($range[1] + $stream->between(-$spread, $spread), $limit);

        return [$low, $high];
    }

    /**
     * Orders a range and widens it to at least `$minWidth` inside `$limit`.
     *
     * @param array{float|int, float|int} $range
     * @param array{float|int, float|int} $limit
     *
     * @return array{float|int, float|int}
     */
    private static function shaped(array $range, float|int $minWidth, array $limit): array
    {
        $ordered = $range[0] <= $range[1] ? [$range[0], $range[1]] : [$range[1], $range[0]];
        if ($ordered[1] - $ordered[0] >= $minWidth) {
            return $ordered;
        }
        $low = max($limit[0], $ordered[0] - $minWidth / 2);

        return [$low, min($limit[1], $low + $minWidth)];
    }

    /**
     * @param array{float|int, float|int} $range
     */
    private static function clamp(float|int $value, array $range): float|int
    {
        return min($range[1], max($range[0], $value));
    }
}
