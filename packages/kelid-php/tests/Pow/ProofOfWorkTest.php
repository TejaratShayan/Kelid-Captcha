<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Pow;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Pow\ProofOfWork;
use TejaratShayan\Kelid\Tests\Support\PuzzleFixture;

/** Proof of work: digests and parameter signatures equal the Node reference (tools/vectors-puzzles.mjs). */
final class ProofOfWorkTest extends TestCase
{
    public function testDigestAndSignatureMatchNode(): void
    {
        /** @var array{secret: string, samples: list<array{salt: string, number: int, digest: string, signature: string, maxNumber: int}>} $pow */
        $pow = PuzzleFixture::all()['pow'];
        foreach ($pow['samples'] as $sample) {
            self::assertSame($sample['digest'], ProofOfWork::digest($sample['salt'], $sample['number']));
            self::assertSame(
                $sample['signature'],
                ProofOfWork::signature($pow['secret'], $sample['salt'], $sample['digest'], $sample['maxNumber']),
            );
            self::assertTrue(ProofOfWork::check($sample['salt'], $sample['digest'], $sample['maxNumber'], $sample['number']));
        }
    }

    public function testCheckRejectsOutOfRangeAndWrongNumbers(): void
    {
        $digest = ProofOfWork::digest('salt', 7);
        self::assertTrue(ProofOfWork::check('salt', $digest, 10, 7));
        self::assertFalse(ProofOfWork::check('salt', $digest, 10, 8));
        self::assertFalse(ProofOfWork::check('salt', $digest, 6, 7), 'above maxNumber');
        self::assertFalse(ProofOfWork::check('salt', $digest, 10, -7));
        self::assertSame(7, ProofOfWork::solve('salt', $digest, 100));
        self::assertNull(ProofOfWork::solve('salt', $digest, 6));
    }
}
