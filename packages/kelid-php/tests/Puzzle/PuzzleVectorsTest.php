<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\JsonCodec;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\SceneFamily;
use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Puzzle\Types\Icons;
use TejaratShayan\Kelid\Tests\Support\PngInspector;
use TejaratShayan\Kelid\Tests\Support\PuzzleFixture;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

/**
 * Golden vectors made by the Node reference (tools/vectors-puzzles.mjs): seeded puzzles of every
 * type in the default and in derived styles. The PHP port must reproduce the public fields, the
 * answer (compared as the exact JSON the server signs, including int/float formatting) and the
 * PNG structure: IHDR/PLTE and the INFLATED image data (the zlib byte stream is not compared, it
 * is implementation specific). A few complete PNGs are compared through their decoded pixels.
 */
final class PuzzleVectorsTest extends TestCase
{
    /**
     * @return iterable<string, array{array<string, mixed>}>
     */
    public static function vectors(): iterable
    {
        return PuzzleFixture::rows('vectors');
    }

    /**
     * @return iterable<string, array{array<string, mixed>}>
     */
    public static function slowVectors(): iterable
    {
        return PuzzleFixture::rows('slow');
    }

    /**
     * @param array<string, mixed> $vector
     */
    #[DataProvider('vectors')]
    public function testPuzzleMatchesNode(array $vector): void
    {
        $this->assertVector($vector);
    }

    /**
     * @param array<string, mixed> $vector
     */
    #[Group('slow')]
    #[DataProvider('slowVectors')]
    public function testManySeedsMatchNode(array $vector): void
    {
        $this->assertVector($vector);
    }

    public function testFixtureCoversEveryFamilyRotateSceneGlyphAndPieceKind(): void
    {
        /** @var array{sceneFamilies: array<string, int>, rotateScenes: array<string, int>, glyphKinds: int, pieceKinds: list<string>, types: array<string, int>, iconLocales: list<string>} $coverage */
        $coverage = PuzzleFixture::all()['coverage'];
        foreach (SceneFamily::cases() as $family) {
            self::assertGreaterThan(0, $coverage['sceneFamilies'][$family->value] ?? 0, "family {$family->value}");
        }
        self::assertCount(8, $coverage['rotateScenes']);
        foreach ($coverage['rotateScenes'] as $index => $count) {
            self::assertGreaterThan(0, $count, "rotate scene $index");
        }
        self::assertSame(40, $coverage['glyphKinds']);
        self::assertEqualsCanonicalizing(['jigsaw', 'polygon', 'star', 'blob'], $coverage['pieceKinds']);
        self::assertCount(11, $coverage['types']);
        self::assertSame(['en', 'fa'], $coverage['iconLocales']);
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function fullPngs(): iterable
    {
        foreach (PuzzleFixture::section('vectors') as $vector) {
            /** @var array<string, mixed> $vector */
            if (isset($vector['fullPng']) && is_string($vector['fullPng'])) {
                yield $vector['fullPng'] => [$vector['fullPng']];
            }
        }
    }

    /** The complete Node PNG and the PHP PNG decode to the same pixels (and the same palette). */
    #[DataProvider('fullPngs')]
    public function testFullPngDecodesToTheSamePixels(string $file): void
    {
        $vector = self::vectorWithPng($file);
        $made = self::generate($vector);
        $png = str_ends_with($file, '-piece.png') ? $made->piece : $made->image;
        self::assertNotNull($png);
        $node = file_get_contents(PuzzleFixture::path($file));
        self::assertIsString($node);

        $expected = PngInspector::decode($node);
        $actual = PngInspector::decode($png);
        self::assertSame($expected['width'], $actual['width']);
        self::assertSame($expected['height'], $actual['height']);
        self::assertSame($expected['colorType'], $actual['colorType']);
        self::assertSame(bin2hex($expected['palette']), bin2hex($actual['palette']));
        self::assertTrue($expected['pixels'] === $actual['pixels'], 'decoded pixels differ');
    }

    /**
     * @param array<string, mixed> $vector
     */
    private function assertVector(array $vector): void
    {
        $made = self::generate($vector);
        $public = [
            'type' => $made->type->value,
            'width' => $made->width,
            'height' => $made->height,
        ];
        foreach (['pieceWidth', 'pieceHeight', 'count', 'columns', 'rows', 'decoys'] as $field) {
            if ($made->{$field} !== null) {
                $public[$field] = $made->{$field};
            }
        }
        self::assertSame(JsonCodec::encode($vector['public']), JsonCodec::encode($public), 'public fields');
        self::assertSame($vector['answerJson'], JsonCodec::encode($made->answer), 'answer');
        self::assertSame($vector['image'], self::report($made->image), 'image PNG');
        if ($vector['piece'] === null) {
            self::assertNull($made->piece);
        } else {
            self::assertNotNull($made->piece);
            self::assertSame($vector['piece'], self::report($made->piece), 'piece PNG');
        }
    }

    /**
     * @param array<string, mixed> $vector
     */
    private static function generate(array $vector): GeneratedPuzzle
    {
        /** @var int $styleIndex */
        $styleIndex = $vector['style'];
        $style = $styleIndex < 0 ? Style::default() : Style::derive(PuzzleFixture::styleSecrets()[$styleIndex]);
        /** @var int $seed */
        $seed = $vector['seed'];
        $rng = new SeededRng($seed, $style);
        /** @var string $type */
        $type = $vector['type'];
        if ($type === 'icons') {
            /** @var string $locale */
            $locale = $vector['locale'];

            return Icons::generate($rng, $locale);
        }
        /** @var class-string $class */
        $class = 'TejaratShayan\\Kelid\\Puzzle\\Types\\' . ucfirst($type);
        /** @var GeneratedPuzzle $made */
        $made = $class::generate($rng);

        return $made;
    }

    /**
     * @return array<string, mixed>
     */
    private static function report(string $png): array
    {
        return PngInspector::inspect($png);
    }

    /**
     * @return array<string, mixed>
     */
    private static function vectorWithPng(string $file): array
    {
        foreach (PuzzleFixture::section('vectors') as $vector) {
            /** @var array<string, mixed> $vector */
            if (($vector['fullPng'] ?? null) === $file) {
                return $vector;
            }
        }
        self::fail("no vector for $file");
    }
}
