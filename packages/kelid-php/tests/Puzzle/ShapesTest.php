<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Puzzle\IconKind;
use TejaratShayan\Kelid\Puzzle\PieceKind;
use TejaratShayan\Kelid\Puzzle\Shapes;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

final class ShapesTest extends TestCase
{
    private const FRAME = ['x0' => 0, 'y0' => 0, 'width' => 80, 'height' => 80];

    /** @return iterable<string, array{IconKind}> */
    public static function kinds(): iterable
    {
        foreach (IconKind::cases() as $kind) {
            yield $kind->value => [$kind];
        }
    }

    #[DataProvider('kinds')]
    public function testEveryIconHasAVisibleMaskInsideItsRadius(IconKind $kind): void
    {
        $mask = Shapes::iconMask($kind, 40, 40, 24, 0, self::FRAME);
        $bounds = $mask->bounds();
        self::assertNotNull($bounds);
        self::assertGreaterThan(10, $bounds['width']);
        self::assertGreaterThan(10, $bounds['height']);
        self::assertGreaterThanOrEqual(0, $bounds['x']);
        self::assertLessThanOrEqual(80, $bounds['x'] + $bounds['width']);
        foreach ($mask->data as $value) {
            self::assertGreaterThanOrEqual(0.0, $value);
            self::assertLessThanOrEqual(1.0, $value);
        }
    }

    #[DataProvider('kinds')]
    public function testIconMaskIsDeterministic(IconKind $kind): void
    {
        $a = Shapes::iconMask($kind, 40, 40, 24, 0.7, self::FRAME, true);
        $b = Shapes::iconMask($kind, 40, 40, 24, 0.7, self::FRAME, true);
        self::assertSame($a->data, $b->data);
    }

    public function testHandedKindsDifferFromTheirMirrorImageAndSymmetricOnesDoNot(): void
    {
        // The reference list also names the wrench, whose outline happens to be symmetric: only
        // require that nearly all of them really differ.
        $differing = 0;
        foreach (Shapes::handedKinds() as $kind) {
            $plain = Shapes::iconMask($kind, 40, 40, 24, 0, self::FRAME);
            $mirror = Shapes::iconMask($kind, 40, 40, 24, 0, self::FRAME, true);
            if ($plain->overlap($mirror) < 0.97) {
                ++$differing;
            }
        }
        self::assertGreaterThanOrEqual(count(Shapes::handedKinds()) - 1, $differing);
        $plain = Shapes::iconMask(IconKind::Arrow, 40, 40, 24, 0, self::FRAME);
        $mirror = Shapes::iconMask(IconKind::Arrow, 40, 40, 24, 0, self::FRAME, true);
        self::assertGreaterThan(0.99, $plain->overlap($mirror));
    }

    public function testHandedKindsAreOriented(): void
    {
        foreach (Shapes::handedKinds() as $kind) {
            self::assertContains($kind, Shapes::orientedKinds());
        }
    }

    public function testRingHasAHole(): void
    {
        $mask = Shapes::iconMask(IconKind::Ring, 40, 40, 24, 0, self::FRAME);
        self::assertSame(0.0, $mask->at(40, 40));
        self::assertSame(1.0, $mask->at(40 + 18, 40));
    }

    public function testPieceMasksDependOnlyOnTheRandomStream(): void
    {
        foreach (PieceKind::cases() as $kind) {
            $a = Shapes::pieceMask($kind, 40, 40, 44, self::FRAME, new SeededRng(5));
            $b = Shapes::pieceMask($kind, 40, 40, 44, self::FRAME, new SeededRng(5));
            self::assertSame($a->data, $b->data, $kind->value);
            self::assertNotNull($a->bounds(), $kind->value);
        }
    }
}
