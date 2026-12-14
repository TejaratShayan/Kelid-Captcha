<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use Closure;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Puzzle\IconKind;
use TejaratShayan\Kelid\Puzzle\SceneFamily;
use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Puzzle\StyleProfile;

final class StyleTest extends TestCase
{
    public function testDerivationIsDeterministic(): void
    {
        self::assertEquals(Style::derive('secret-a'), Style::derive('secret-a'));
        self::assertNotEquals(Style::derive('secret-a')->toArray(), Style::derive('secret-b')->toArray());
    }

    public function testDefaultCoversEverySceneFamilyAndStaysInBounds(): void
    {
        $default = Style::default();
        self::assertCount(count(SceneFamily::cases()), $default->familyWeights);
        self::assertSame([], $default->droppedGlyphs);
        self::assertSame(1, $default->glyphOutline);
    }

    public function testDerivedValuesStayInsideTheBounds(): void
    {
        $bounds = Style::bounds();
        for ($i = 0; $i < 60; ++$i) {
            $style = Style::derive("secret-$i");
            $this->assertStyleInBounds($style, $bounds);
        }
    }

    public function testDefaultStyleSecretIsStableHex(): void
    {
        $secret = Style::defaultStyleSecret('main-secret');
        self::assertMatchesRegularExpression('/^[0-9a-f]{64}$/', $secret);
        self::assertSame($secret, Style::defaultStyleSecret('main-secret'));
        self::assertNotSame($secret, Style::defaultStyleSecret('main-secreu'));
    }

    public function testDefaultStyleSecretRejectsAnEmptySecret(): void
    {
        $this->expectException(InvalidArgumentException::class);
        Style::defaultStyleSecret('');
    }

    public function testAllowedGlyphsDropsTheStyleKindsButKeepsEnough(): void
    {
        $base = Style::default();
        $kinds = [IconKind::Star, IconKind::Heart, IconKind::Moon, IconKind::Key];
        $dropping = new StyleProfile(
            hueShift: 0,
            hueGamma: 1,
            paletteSpread: $base->paletteSpread,
            paletteSaturation: $base->paletteSaturation,
            paletteLightness: $base->paletteLightness,
            familyWeights: $base->familyWeights,
            cloudAmplitude: $base->cloudAmplitude,
            cloudCell: $base->cloudCell,
            lineCount: $base->lineCount,
            lineWidth: $base->lineWidth,
            lineOpacity: $base->lineOpacity,
            grain: $base->grain,
            ditherPhase: 0,
            glyphSaturation: $base->glyphSaturation,
            glyphLightness: $base->glyphLightness,
            glyphHueJitter: 8,
            glyphOutline: 1,
            glyphShadow: $base->glyphShadow,
            droppedGlyphs: [IconKind::Star, IconKind::Heart],
            decoyVariation: 1,
        );
        self::assertSame([IconKind::Moon, IconKind::Key], Style::allowedGlyphs($dropping, $kinds, 2));
        self::assertSame($kinds, Style::allowedGlyphs($dropping, $kinds, 3), 'never fewer than minKeep');
    }

    public function testProfileRejectsAnUnorderedRange(): void
    {
        $base = Style::default();
        $this->expectException(InvalidArgumentException::class);
        new StyleProfile(
            hueShift: 0,
            hueGamma: 1,
            paletteSpread: [90, 25],
            paletteSaturation: $base->paletteSaturation,
            paletteLightness: $base->paletteLightness,
            familyWeights: $base->familyWeights,
            cloudAmplitude: $base->cloudAmplitude,
            cloudCell: $base->cloudCell,
            lineCount: $base->lineCount,
            lineWidth: $base->lineWidth,
            lineOpacity: $base->lineOpacity,
            grain: $base->grain,
            ditherPhase: 0,
            glyphSaturation: $base->glyphSaturation,
            glyphLightness: $base->glyphLightness,
            glyphHueJitter: 8,
            glyphOutline: 1,
            glyphShadow: $base->glyphShadow,
            droppedGlyphs: [],
            decoyVariation: 1,
        );
    }

    /**
     * @param array{float|int, float|int} $value
     * @param Closure(float|int, string): void $within
     */
    private function assertRange(array $value, string $key, Closure $within): void
    {
        self::assertLessThanOrEqual($value[1], $value[0], "$key ordered");
        $within($value[0], $key);
        $within($value[1], $key);
    }

    /**
     * @param array<string, array{float|int, float|int}|int> $bounds
     */
    private function assertStyleInBounds(StyleProfile $s, array $bounds): void
    {
        $within = function (float|int $value, string $key) use ($bounds): void {
            $limit = $bounds[$key];
            self::assertIsArray($limit);
            self::assertGreaterThanOrEqual($limit[0], $value, $key);
            self::assertLessThanOrEqual($limit[1], $value, $key);
        };
        self::assertGreaterThanOrEqual(0, $s->hueShift);
        self::assertLessThan(360, $s->hueShift);
        $within($s->hueGamma, 'hueGamma');
        $this->assertRange($s->paletteSpread, 'paletteSpread', $within);
        $this->assertRange($s->paletteSaturation, 'paletteSaturation', $within);
        $this->assertRange($s->paletteLightness, 'paletteLightness', $within);
        $this->assertRange($s->cloudAmplitude, 'cloudAmplitude', $within);
        $this->assertRange($s->cloudCell, 'cloudCell', $within);
        $this->assertRange($s->lineCount, 'lineCount', $within);
        $this->assertRange($s->lineWidth, 'lineWidth', $within);
        $this->assertRange($s->lineOpacity, 'lineOpacity', $within);
        $this->assertRange($s->grain, 'grain', $within);
        $this->assertRange($s->glyphSaturation, 'glyphSaturation', $within);
        $this->assertRange($s->glyphLightness, 'glyphLightness', $within);
        $within($s->glyphHueJitter, 'glyphHueJitter');
        $within($s->glyphOutline, 'glyphOutline');
        $within($s->glyphShadow['dx'], 'glyphShadowDx');
        $within($s->glyphShadow['dy'], 'glyphShadowDy');
        $within($s->glyphShadow['opacity'], 'glyphShadowOpacity');
        $within($s->decoyVariation, 'decoyVariation');
        self::assertGreaterThanOrEqual(0, $s->ditherPhase);
        self::assertLessThanOrEqual(15, $s->ditherPhase);
        self::assertLessThanOrEqual(3, count($s->droppedGlyphs));
        self::assertGreaterThanOrEqual($bounds['minGlyphs'], count(IconKind::cases()) - count($s->droppedGlyphs));
        self::assertCount(count(SceneFamily::cases()), $s->familyWeights);
        foreach ($s->familyWeights as $weight) {
            $within($weight, 'familyWeight');
        }
    }
}
