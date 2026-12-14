<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\FailureReason;
use TejaratShayan\Kelid\Challenge\IssuedChallenge;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Tests\Support\AnswerSolutions;
use TejaratShayan\Kelid\Tests\Support\KelidWorld;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;

/**
 * Kelid with the real drawing (no `puzzleSource` seam). Drawing takes a second or two per puzzle,
 * so only a handful of types run here; the others are covered with known answers in KelidTest.
 */
final class KelidRealPuzzlesTest extends TestCase
{
    /** @return iterable<string, array{PuzzleType}> */
    public static function types(): iterable
    {
        foreach ([PuzzleType::Slider, PuzzleType::Rotate, PuzzleType::Icons, PuzzleType::Odd, PuzzleType::Swap, PuzzleType::Ring, PuzzleType::Scale] as $type) {
            yield $type->value => [$type];
        }
    }

    private static function world(?string $styleSecret = null): KelidWorld
    {
        // The motion check is off: the traces of a person are not what is tested here.
        return new KelidWorld(['puzzleSource' => null, 'trace' => false, 'minSolveMs' => 0, 'powDifficulty' => 100, 'styleSecret' => $styleSecret]);
    }

    /** @return array{int, int} width and height from the PNG header */
    private static function pngSize(string $dataUrl): array
    {
        self::assertStringStartsWith('data:image/png;base64,', $dataUrl);
        $png = base64_decode(substr($dataUrl, strlen('data:image/png;base64,')), true);
        self::assertIsString($png);
        self::assertSame("\x89PNG\r\n\x1a\n", substr($png, 0, 8));
        /** @var array{1: int, 2: int} $size */
        $size = unpack('N2', substr($png, 16, 8));

        return [$size[1], $size[2]];
    }

    #[DataProvider('types')]
    public function testIssuesAndVerifiesARealPuzzle(PuzzleType $type): void
    {
        $w = self::world();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: $type));
        self::assertSame($type, $challenge->type);
        self::assertSame([$challenge->width, $challenge->height], self::pngSize((string) $challenge->image));
        if ($challenge->piece !== null) {
            self::assertSame([$challenge->pieceWidth, $challenge->pieceHeight], self::pngSize($challenge->piece));
        }
        self::assertGreaterThan(100, $challenge->width);

        $record = self::record($w, $challenge);
        self::assertSame($type->value, $record['puzzle']['kind']);
        self::assertSame(
            hash_hmac('sha256', 'puzzle.' . $challenge->id . '.' . \TejaratShayan\Kelid\Challenge\JsonCodec::encode($record['puzzle']), KelidWorld::SECRET),
            $record['puzzleMac'],
        );
        self::assertStringNotContainsString('tolerance', json_encode($challenge, JSON_THROW_ON_ERROR));

        $good = ['id' => $challenge->id, 'powNumber' => KnownPuzzles::powNumber($challenge)] + AnswerSolutions::fromAnswer($record['puzzle']);
        $verdict = $w->kelid->verify($good, new VerifyContext('login'));
        self::assertTrue($verdict->ok, json_encode($w->lastEvent()) . ' ' . json_encode($record['puzzle']));
        self::assertSame($type, $verdict->proof?->type);

        // A wrong answer of a fresh puzzle of the same type fails and burns it.
        $second = $w->kelid->challenge(new ChallengeRequest('login', type: $type));
        $record2 = self::record($w, $second);
        $bad = self::spoil(AnswerSolutions::fromAnswer($record2['puzzle'])) + ['id' => $second->id, 'powNumber' => KnownPuzzles::powNumber($second)];
        self::assertSame(FailureReason::Invalid, $w->kelid->verify($bad, new VerifyContext('login'))->reason);
        self::assertSame('wrong', $w->lastEvent()->outcome);
    }

    public function testTheStyleSecretChangesTheLookOnlyAndTheDefaultIsDerivedFromTheSecret(): void
    {
        $a = self::world();
        $b = self::world();
        $c = self::world('explicit-style-secret');
        self::assertEquals($a->kelid->style(), $b->kelid->style());
        self::assertEquals(Style::derive(Style::defaultStyleSecret(KelidWorld::SECRET)), $a->kelid->style());
        self::assertEquals(Style::derive('explicit-style-secret'), $c->kelid->style());
        self::assertNotEquals($a->kelid->style(), $c->kelid->style());
        self::assertNotSame(Style::defaultStyleSecret(KelidWorld::SECRET), Style::defaultStyleSecret(KelidWorld::SECRET . 'x'));
        // The look is not a secret-signing matter: a challenge of one installation verifies in another with a different look.
        $w1 = self::world();
        $w2 = new KelidWorld(['store' => $w1->store, 'puzzleSource' => null, 'trace' => false, 'minSolveMs' => 0, 'powDifficulty' => 100, 'styleSecret' => 'another-look']);
        $challenge = $w1->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Odd));
        $record = self::record($w1, $challenge);
        $good = ['id' => $challenge->id, 'powNumber' => KnownPuzzles::powNumber($challenge)] + AnswerSolutions::fromAnswer($record['puzzle']);
        self::assertTrue($w2->kelid->verify($good, new VerifyContext('login'))->ok);
    }

    /**
     * A solution that is surely wrong: every answer field moved far from the right one.
     *
     * @param array<string, mixed> $solution
     *
     * @return array<string, mixed>
     */
    private static function spoil(array $solution): array
    {
        foreach (['x' => 100, 'y' => 70] as $key => $shift) {
            if (isset($solution[$key])) {
                $solution[$key] += $shift;
            }
        }
        if (isset($solution['angle'])) {
            $solution['angle'] += 90;
        }
        if (isset($solution['scale'])) {
            $solution['scale'] = 0.3;
        }
        if (isset($solution['taps'])) {
            $solution['taps'] = array_map(static fn(): array => ['x' => 1, 'y' => 1], $solution['taps']);
        }

        return $solution;
    }

    /** @return array<string, mixed> */
    private static function record(KelidWorld $w, IssuedChallenge $challenge): array
    {
        return json_decode((string) $w->store->get('challenge:' . $challenge->id), true, 32, JSON_THROW_ON_ERROR);
    }
}
