<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Pow\ProofOfWork;
use TejaratShayan\Kelid\Tests\Support\KelidWorld;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;
use TejaratShayan\Kelid\Tests\Support\NodeTool;
use TejaratShayan\Kelid\Tests\Support\TraceFixtures;

/**
 * The real browser client code of @tejaratshayan/kelid-web (tools/web-client-solve.mjs, run headless
 * in Node) solves the proof of work of PHP-issued challenges and assembles the solution object; PHP
 * must accept it. Skipped when Node or the built web package is missing.
 */
final class WebClientTest extends TestCase
{
    protected function setUp(): void
    {
        if (NodeTool::binary() === null) {
            self::markTestSkipped('Node is not available.');
        }
        if (!NodeTool::webLibraryBuilt()) {
            self::markTestSkipped('The web package is not built (npm run build -w @tejaratshayan/kelid-web).');
        }
    }

    /** @return iterable<string, array{PuzzleType}> */
    public static function types(): iterable
    {
        foreach (PuzzleType::cases() as $type) {
            yield $type->value => [$type];
        }
    }

    /**
     * @param array<string, mixed> $challenge
     * @param array<string, mixed> $answer
     *
     * @return array{string, array<string, mixed>} the kind the client saw, the solution it built
     */
    private static function clientSolve(array $challenge, array $answer): array
    {
        [$code, $stdout, $stderr] = NodeTool::run('web-client-solve.mjs', [], json_encode(['challenge' => $challenge, 'answer' => $answer], JSON_THROW_ON_ERROR));
        self::assertSame(0, $code, 'the headless client failed: ' . $stderr);
        /** @var array{kind: string, solution: array<string, mixed>} $decoded */
        $decoded = json_decode($stdout, true, 64, JSON_THROW_ON_ERROR);

        return [$decoded['kind'], $decoded['solution']];
    }

    #[DataProvider('types')]
    public function testThePuzzleSolutionOfTheWebClientVerifiesInPhp(PuzzleType $type): void
    {
        $w = new KelidWorld(['powDifficulty' => 3000]);
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: $type));
        $full = $w->solver->solve($challenge);
        $answer = $full;
        unset($answer['id'], $answer['powNumber']);

        [$kind, $solution] = self::clientSolve($challenge->toArray(), $answer);

        self::assertSame('puzzle', $kind);
        self::assertSame($challenge->id, $solution['id']);
        self::assertSame(ProofOfWork::solve($challenge->pow['salt'] ?? '', $challenge->pow['challenge'] ?? '', 3000), $solution['powNumber']);
        self::assertEquals($full, $solution);
        $w->advance(5000);
        $verdict = $w->kelid->verify($solution, new VerifyContext('login'));
        self::assertTrue($verdict->ok, json_encode($w->lastEvent()));
        self::assertSame($type, $verdict->proof?->type);
    }

    public function testTheWebClientSearchFindsEveryNumberOfARangeWithManyDigits(): void
    {
        // Numbers of 1 to 6 digits cross the SHA-256 block boundary of the salt+digits message.
        $w = new KelidWorld(['powDifficulty' => 400_000]);
        foreach ([1, 2, 3, 4, 5] as $round) {
            $challenge = $w->kelid->challenge(new ChallengeRequest('a', level: Level::Pow, powDifficulty: [9, 99, 999, 9999, 99_999][$round - 1]));
            [$kind, $solution] = self::clientSolve($challenge->toArray(), []);
            self::assertSame('pow', $kind);
            $w->advance(10);
            self::assertTrue($w->kelid->verify($solution, new VerifyContext('a', required: Level::Pow))->ok);
        }
    }

    public function testTheCheckboxSolutionOfTheWebClientVerifiesInPhp(): void
    {
        $w = new KelidWorld(['checkbox' => true, 'powDifficulty' => 2000]);
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', level: Level::Checkbox));
        $trace = TraceFixtures::humanDrag(8, 140, seed: 77, durationMs: 700, fromY: 28, toY: 28);
        $last = $trace[count($trace) - 1];
        $answer = [
            'type' => 'checkbox', 'input' => 'pointer', 'click' => ['x' => $last->x, 'y' => $last->y],
            'box' => ['width' => 300, 'height' => 56], 'elapsedMs' => 2500, 'trace' => KnownPuzzles::traceBody($trace),
        ];
        [$kind, $solution] = self::clientSolve($challenge->toArray(), $answer);
        self::assertSame('checkbox', $kind);
        $w->advance(3000);
        $verdict = $w->kelid->verify($solution, new VerifyContext('login', required: Level::Checkbox));
        self::assertTrue($verdict->ok, json_encode($w->lastEvent()));
        self::assertSame(Level::Checkbox, $verdict->proof?->level);
        self::assertSame('pointer', $verdict->proof?->input);
    }

    public function testTheAccessibleSolutionOfTheWebClientVerifiesInPhp(): void
    {
        $w = new KelidWorld(['accessible' => true, 'powDifficulty' => 2000]);
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', accessible: true));
        $record = json_decode((string) $w->store->get('challenge:' . $challenge->id), true, 32, JSON_THROW_ON_ERROR);
        [$kind, $solution] = self::clientSolve($challenge->toArray(), ['text' => $record['puzzle']['expected'], 'input' => 'keyboard']);
        self::assertSame('accessible', $kind);
        $w->advance(2000);
        $verdict = $w->kelid->verify($solution, new VerifyContext('login'));
        self::assertTrue($verdict->ok, json_encode($w->lastEvent()));
        self::assertTrue($verdict->proof?->accessible);
    }

    public function testTheWebClientRefusesAMalformedChallengeBody(): void
    {
        $w = new KelidWorld();
        $challenge = $w->kelid->challenge(new ChallengeRequest('login', type: PuzzleType::Rotate))->toArray();
        $challenge['image'] = 'https://evil.example/pixel.png';
        [$code, , $stderr] = NodeTool::run('web-client-solve.mjs', [], json_encode(['challenge' => $challenge, 'answer' => ['type' => 'rotate', 'angle' => 1]], JSON_THROW_ON_ERROR));
        self::assertNotSame(0, $code, 'the client must refuse a remote picture URL: ' . $stderr);
    }
}
