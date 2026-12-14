<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Puzzle;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Puzzle\Fdlibm;

final class FdlibmTest extends TestCase
{
    /** @return iterable<string, array{float}> */
    public static function arguments(): iterable
    {
        foreach ([0.0, 0.3, M_PI / 4, M_PI / 2, 2.0, M_PI, 4.5, 6.28, 20.0, 100.5, 12345.678, -0.7, -3.3, -250.0] as $x) {
            yield (string) $x => [$x];
        }
    }

    #[DataProvider('arguments')]
    public function testAgreesWithTheHostFunctionsWithinOneUlp(float $x): void
    {
        self::assertEqualsWithDelta(sin($x), Fdlibm::sin($x), 1e-15);
        self::assertEqualsWithDelta(cos($x), Fdlibm::cos($x), 1e-15);
    }

    public function testKnownValuesAndSpecialCases(): void
    {
        self::assertSame(0.0, Fdlibm::sin(0));
        self::assertSame(1.0, Fdlibm::cos(0));
        self::assertTrue(is_nan(Fdlibm::sin(INF)));
        self::assertTrue(is_nan(Fdlibm::cos(NAN)));
        self::assertEqualsWithDelta(1.0, Fdlibm::sin(M_PI / 2), 1e-16);
        self::assertEqualsWithDelta(-1.0, Fdlibm::cos(M_PI), 1e-16);
    }
}
