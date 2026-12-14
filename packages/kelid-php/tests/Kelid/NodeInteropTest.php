<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use ReflectionProperty;
use stdClass;
use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\JsonCodec;
use TejaratShayan\Kelid\Challenge\KelidEvent;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Motion\TraceLimits;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Store\MemoryStore;
use TejaratShayan\Kelid\Tests\Support\FixedRandom;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;

/**
 * Golden vectors of the Node library (tools/vectors-kelid.mjs): its store records are loaded into a
 * PHP MemoryStore with the same secret and PHP must reach the same verdict, proof and event for
 * every solution. This proves that a challenge issued by Node verifies in PHP (a shared store, or a
 * migration), including the answer MACs over the JavaScript number format.
 *
 * @phpstan-type Step array{atMs: int, note: string, solution: mixed, context: array<string, mixed>, expect: array{ok: bool, reason: string|null, proof: array<string, mixed>|null, events: list<array<string, mixed>>}}
 * @phpstan-type Issued array{atMs: int, request: array<string, mixed>, challenge: array<string, mixed>, key: string, value: string, ttlSeconds: int}
 * @phpstan-type Case array{name: string, options: array<string, mixed>, issued: list<Issued>, steps: list<Step>}
 */
final class NodeInteropTest extends TestCase
{
    /** @var array{secret: string, cases: list<Case>, numbers: list<array{bits: string, json: string}>, strings: list<array{value: string, json: string}>, answerMacs: list<array{type: string, seed: int, style: string, id: string, answerJson: string, mac: string}>}|null */
    private static ?array $fixture = null;

    /** @return array{secret: string, cases: list<Case>, numbers: list<array{bits: string, json: string}>, strings: list<array{value: string, json: string}>, answerMacs: list<array{type: string, seed: int, style: string, id: string, answerJson: string, mac: string}>} */
    private static function fixture(): array
    {
        if (self::$fixture === null) {
            $path = __DIR__ . '/../Fixtures/kelid-vectors.json';
            self::assertFileExists($path, 'run `node tools/vectors-kelid.mjs` to create the fixture');
            /** @var array{secret: string, cases: list<Case>, numbers: list<array{bits: string, json: string}>, strings: list<array{value: string, json: string}>, answerMacs: list<array{type: string, seed: int, style: string, id: string, answerJson: string, mac: string}>} $data */
            $data = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
            self::$fixture = $data;
        }

        return self::$fixture;
    }

    /** @return iterable<string, array{int}> */
    public static function cases(): iterable
    {
        foreach (self::fixture()['cases'] as $index => $case) {
            yield $case['name'] => [$index];
        }
    }

    /** @return array<string, mixed> */
    private static function eventArray(KelidEvent $event): array
    {
        return array_filter(
            ['event' => $event->event, 'type' => $event->type, 'outcome' => $event->outcome, 'finding' => $event->finding],
            static fn(mixed $v): bool => $v !== null,
        );
    }

    #[DataProvider('cases')]
    public function testPhpJudgesNodeIssuedChallengesLikeNode(int $index): void
    {
        $case = self::fixture()['cases'][$index];
        $events = [];
        $clock = new stdClass();
        $clock->now = 0;
        $read = static fn(): int => $clock->now;
        $store = new MemoryStore($read);
        $o = $case['options'];
        $kelid = new Kelid(new KelidOptions(
            secret: self::fixture()['secret'],
            store: $store,
            ttlSeconds: (int) $o['ttlSeconds'],
            accessible: (bool) $o['accessible'],
            powDifficulty: $o['powDifficulty'] === false ? false : (int) $o['powDifficulty'],
            trace: (bool) $o['trace'],
            traceLimits: $o['minDragDurationMs'] === null ? null : new TraceLimits(minDragDurationMs: (int) $o['minDragDurationMs']),
            detectTraceReplay: (bool) $o['detectTraceReplay'],
            minSolveMs: (int) $o['minSolveMs'],
            checkbox: (bool) $o['checkbox'],
            checkboxMinElapsedMs: (int) $o['checkboxMinElapsedMs'],
            clock: $read,
            random: new FixedRandom('interop'),
            onEvent: static function (KelidEvent $event) use (&$events): void {
                $events[] = $event;
            },
        ));

        foreach ($case['issued'] as $issued) {
            $clock->now = $issued['atMs'];
            self::assertTrue($store->set($issued['key'], $issued['value'], $issued['ttlSeconds']));
        }
        foreach ($case['steps'] as $number => $step) {
            $clock->now = $step['atMs'];
            $events = [];
            $context = $step['context'];
            $verdict = $kelid->verify($step['solution'], new VerifyContext(
                (string) $context['action'],
                isset($context['bindTo']) ? (string) $context['bindTo'] : null,
                Level::from((string) ($context['required'] ?? 'captcha')),
                isset($context['softContext']) ? array_map('strval', (array) $context['softContext']) : null,
            ));
            $label = $case['name'] . ' / step ' . $number . ' (' . $step['note'] . ')';
            $expect = $step['expect'];
            self::assertSame($expect['events'], array_map(self::eventArray(...), $events), $label . ': events');
            self::assertSame($expect['ok'], $verdict->ok, $label . ': verdict');
            self::assertSame($expect['reason'], $verdict->reason?->value, $label . ': reason');
            if ($expect['proof'] === null) {
                self::assertNull($verdict->proof, $label);
            } else {
                $proof = $verdict->proof;
                self::assertNotNull($proof, $label);
                self::assertSame($expect['proof'], [
                    'action' => $proof->action,
                    'level' => $proof->level->value,
                    'type' => $proof->type?->value,
                    'bindTo' => $proof->bindTo,
                    'verifiedAt' => $proof->verifiedAt,
                    'accessible' => $proof->accessible,
                    'input' => $proof->input,
                ], $label . ': proof');
            }
        }
    }

    /** @return iterable<string, array{int}> */
    public static function fakeIssuance(): iterable
    {
        foreach (self::fixture()['cases'] as $index => $case) {
            if (str_starts_with($case['name'], 'fake') && !str_contains($case['name'], 'tampered') && !$case['options']['accessible']) {
                yield $case['name'] => [$index];
            }
        }
    }

    /**
     * PHP issues the same requests with the same clock: the wire format of the public challenge (key
     * order, pictures, sizes, pow parameters except the random parts) equals Node's.
     */
    #[DataProvider('fakeIssuance')]
    public function testThePublicChallengeHasTheShapeNodeSends(int $index): void
    {
        $case = self::fixture()['cases'][$index];
        $clock = new stdClass();
        $clock->now = 0;
        $o = $case['options'];
        $kelid = new Kelid(new KelidOptions(
            secret: self::fixture()['secret'],
            store: new MemoryStore(static fn(): int => $clock->now),
            ttlSeconds: (int) $o['ttlSeconds'],
            powDifficulty: $o['powDifficulty'] === false ? false : (int) $o['powDifficulty'],
            checkbox: (bool) $o['checkbox'],
            clock: static fn(): int => $clock->now,
            random: new FixedRandom('shape'),
            puzzleSource: static fn(PuzzleType $t): GeneratedPuzzle => KnownPuzzles::source($t),
        ));
        foreach ($case['issued'] as $issued) {
            $clock->now = $issued['atMs'];
            $request = $issued['request'];
            $mine = $kelid->challenge(new ChallengeRequest(
                action: (string) $request['action'],
                bindTo: isset($request['bindTo']) ? (string) $request['bindTo'] : null,
                avoid: isset($request['avoid']) ? PuzzleType::from((string) $request['avoid']) : null,
                type: isset($request['type']) ? PuzzleType::from((string) $request['type']) : null,
                level: isset($request['level']) ? Level::from((string) $request['level']) : null,
                softContext: isset($request['softContext']) ? array_map('strval', (array) $request['softContext']) : null,
                powDifficulty: isset($request['powDifficulty']) ? (int) $request['powDifficulty'] : null,
            ))->toArray();
            $node = $issued['challenge'];
            self::assertSame(array_keys($node), array_keys($mine), 'key order');
            foreach (['level', 'type', 'image', 'width', 'height', 'piece', 'pieceWidth', 'pieceHeight', 'count', 'columns', 'rows', 'issuedAt', 'expiresAt'] as $key) {
                self::assertSame($node[$key] ?? null, $mine[$key] ?? null, $key);
            }
            /** @var array<string, mixed>|null $nodePow */
            $nodePow = $node['pow'] ?? null;
            /** @var array<string, mixed>|null $myPow */
            $myPow = $mine['pow'] ?? null;
            self::assertSame($nodePow === null, $myPow === null);
            if ($nodePow !== null && $myPow !== null) {
                self::assertSame(array_keys($nodePow), array_keys($myPow));
                self::assertSame($nodePow['algorithm'], $myPow['algorithm']);
                self::assertSame($nodePow['maxNumber'], $myPow['maxNumber']);
                self::assertSame(strlen((string) $nodePow['salt']), strlen((string) $myPow['salt']));
                self::assertSame(strlen((string) $nodePow['challenge']), strlen((string) $myPow['challenge']));
                self::assertSame(strlen((string) $nodePow['signature']), strlen((string) $myPow['signature']));
            }
            // The stored record has the keys Node stores, in the same order.
            $nodeRecord = json_decode($issued['value'], true, 32, JSON_THROW_ON_ERROR);
            $myRecord = json_decode((string) $this->peek($kelid, (string) $mine['id']), true, 32, JSON_THROW_ON_ERROR);
            self::assertSame(array_keys($nodeRecord), array_keys($myRecord), 'record keys');
            self::assertSame($nodeRecord['puzzle'] ?? null, $myRecord['puzzle'] ?? null, 'record answer');
            self::assertSame($nodeRecord['bind'], $myRecord['bind']);
            self::assertSame($nodeRecord['issuedAtMs'], $myRecord['issuedAtMs']);
            self::assertSame($nodeRecord['soft'] ?? null, $myRecord['soft'] ?? null);
        }
    }

    private function peek(Kelid $kelid, string $id): ?string
    {
        $store = (new ReflectionProperty($kelid, 'store'))->getValue($kelid);
        self::assertInstanceOf(MemoryStore::class, $store);

        return $store->get('challenge:' . $id);
    }

    /** @return iterable<string, array{string, string}> */
    public static function numbers(): iterable
    {
        foreach (self::fixture()['numbers'] as $i => $n) {
            yield $i . ' ' . $n['json'] => [$n['bits'], $n['json']];
        }
    }

    public function testNumbersPrintLikeJsonStringify(): void
    {
        $checked = 0;
        foreach (self::fixture()['numbers'] as $n) {
            $unpacked = unpack('E', (string) hex2bin($n['bits']));
            self::assertIsArray($unpacked);
            /** @var float $float */
            $float = $unpacked[1];
            self::assertSame($n['json'], JsonCodec::number($float), 'bits ' . $n['bits']);
            self::assertSame($n['json'], JsonCodec::encode($float));
            ++$checked;
        }
        self::assertGreaterThan(8000, $checked);
    }

    public function testStringsPrintLikeJsonStringify(): void
    {
        foreach (self::fixture()['strings'] as $s) {
            self::assertSame($s['json'], JsonCodec::encode($s['value']), $s['json']);
        }
    }

    public function testTheAnswerMacOfEveryPuzzleTypeEqualsNodes(): void
    {
        $seen = [];
        foreach (self::fixture()['answerMacs'] as $m) {
            $decoded = json_decode($m['answerJson'], true, 32, JSON_THROW_ON_ERROR);
            self::assertIsArray($decoded);
            $label = $m['type'] . ' seed ' . $m['seed'] . ' ' . $m['style'];
            self::assertSame($m['answerJson'], JsonCodec::encode($decoded), $label . ': the signed JSON form');
            self::assertSame($m['mac'], hash_hmac('sha256', 'puzzle.' . $m['id'] . '.' . JsonCodec::encode($decoded), self::fixture()['secret']), $label);
            $seen[$m['type']] = true;
        }
        self::assertCount(11, $seen);
    }
}
