<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\JsonCodec;
use TejaratShayan\Kelid\Puzzle\Accessible;
use TejaratShayan\Kelid\Puzzle\Glyph;
use TejaratShayan\Kelid\Puzzle\Icon;
use TejaratShayan\Kelid\Puzzle\IconKind;
use TejaratShayan\Kelid\Puzzle\Mask;
use TejaratShayan\Kelid\Puzzle\PieceKind;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Shapes;
use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Tests\Support\PuzzleFixture;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

/** Styles, glyph and piece masks, accessible-answer normalization against the Node reference. */
final class StyleVectorsTest extends TestCase
{
    public function testDefaultAndDerivedStylesMatchNode(): void
    {
        self::assertSame(JsonCodec::encode(PuzzleFixture::all()['defaultStyle']), JsonCodec::encode(Style::default()->toArray()));
        foreach (PuzzleFixture::section('derivedStyles') as $vector) {
            /** @var array{secret: string, style: array<string, mixed>, allowed: list<string>} $vector */
            $style = Style::derive($vector['secret']);
            self::assertSame(JsonCodec::encode($vector['style']), JsonCodec::encode($style->toArray()), "style of {$vector['secret']}");
            $allowed = array_map(static fn(IconKind $kind): string => $kind->value, Style::allowedGlyphs($style, IconKind::cases()));
            self::assertSame($vector['allowed'], $allowed, "allowed glyphs of {$vector['secret']}");
        }
    }

    public function testDefaultStyleSecretMatchesNode(): void
    {
        foreach (PuzzleFixture::section('styleSecretDerivation') as $vector) {
            /** @var array{secret: string, derived: string} $vector */
            self::assertSame($vector['derived'], Style::defaultStyleSecret($vector['secret']));
        }
    }

    public function testEveryGlyphKindMaskAndDrawingMatchesNode(): void
    {
        $seen = 0;
        foreach (PuzzleFixture::section('glyphs') as $index => $vector) {
            /** @var array{kind: string, masks: list<array{cx: float|int, cy: float|int, radius: float|int, angle: float|int, mirror: bool, x0: int, y0: int, width: int, height: int, sha: string}>, drawn: list<array{style: int, sha: string}>} $vector */
            $kind = IconKind::from($vector['kind']);
            foreach ($vector['masks'] as $variant) {
                $frame = [
                    'x0' => (int) floor($variant['cx'] - $variant['radius'] - 4),
                    'y0' => (int) floor($variant['cy'] - $variant['radius'] - 4),
                    'width' => (int) ceil($variant['radius'] * 2 + 8),
                    'height' => (int) ceil($variant['radius'] * 2 + 8),
                ];
                $mask = Shapes::iconMask($kind, $variant['cx'], $variant['cy'], $variant['radius'], $variant['angle'], $frame, $variant['mirror']);
                self::assertSame(array_slice($variant, 5), self::maskReport($mask), "mask of {$kind->value}");
            }
            foreach ($vector['drawn'] as $drawn) {
                $raster = new Raster(88, 88);
                $raster->fill([200, 210, 220]);
                $style = $drawn['style'] < 0 ? Style::default() : Style::derive(PuzzleFixture::styleSecrets()[$drawn['style']]);
                Glyph::drawIcon($raster, new Icon($kind, [30 + $index * 5, 120, 200 - $index * 4]), 44, 44, 28, 0.4 + $index * 0.17, $index % 2 === 1, $style);
                self::assertSame($drawn['sha'], hash('sha256', pack('C*', ...$raster->data)), "drawn {$kind->value} style {$drawn['style']}");
            }
            ++$seen;
        }
        self::assertSame(count(IconKind::cases()), $seen);
    }

    public function testEveryPieceKindMaskMatchesNode(): void
    {
        $kinds = [];
        foreach (PuzzleFixture::section('pieces') as $vector) {
            /** @var array{kind: string, seed: int, size: int, x0: int, y0: int, width: int, height: int, sha: string, next: float|int} $vector */
            $rng = new SeededRng($vector['seed'], Style::default());
            $mask = Shapes::pieceMask(PieceKind::from($vector['kind']), 60.5, 58, $vector['size'], ['x0' => 0, 'y0' => 0, 'width' => 128, 'height' => 120], $rng);
            self::assertSame(
                ['x0' => $vector['x0'], 'y0' => $vector['y0'], 'width' => $vector['width'], 'height' => $vector['height'], 'sha' => $vector['sha']],
                self::maskReport($mask),
                "piece {$vector['kind']} seed {$vector['seed']}",
            );
            self::assertSame((float) $vector['next'], $rng->float(), 'rng position after the piece');
            $kinds[$vector['kind']] = true;
        }
        self::assertCount(count(PieceKind::cases()), $kinds);
    }

    public function testAccessibleNormalizationMatchesNode(): void
    {
        foreach (PuzzleFixture::section('accessible') as $vector) {
            /** @var array{raw: string, normalized: string} $vector */
            self::assertSame($vector['normalized'], Accessible::normalize($vector['raw']), 'normalize ' . json_encode($vector['raw']));
        }
    }

    /**
     * @return array{x0: int, y0: int, width: int, height: int, sha: string}
     */
    private static function maskReport(Mask $mask): array
    {
        $bytes = '';
        foreach (array_chunk($mask->data, 4096) as $chunk) {
            $bytes .= pack('g*', ...$chunk);
        }

        return ['x0' => $mask->x0, 'y0' => $mask->y0, 'width' => $mask->width, 'height' => $mask->height, 'sha' => hash('sha256', $bytes)];
    }
}
