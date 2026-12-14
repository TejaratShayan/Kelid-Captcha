<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Http;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Exception\BusyException;
use TejaratShayan\Kelid\Http\BodyDecoder;
use TejaratShayan\Kelid\Http\ChallengeEndpoint;
use TejaratShayan\Kelid\Http\HttpOptions;
use TejaratShayan\Kelid\Http\PlainRequest;
use TejaratShayan\Kelid\Http\RequestInfo;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Store\MemoryStore;
use TejaratShayan\Kelid\Tests\Support\GateWorld;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;
use Throwable;

/** `POST /kelid/challenge` without a framework (a port of the http tests of the reference). */
final class ChallengeEndpointTest extends TestCase
{
    private function endpoint(?GateWorld $w = null, ?HttpOptions $options = null): ChallengeEndpoint
    {
        $w ??= new GateWorld(pow: 200);

        return new ChallengeEndpoint($w->gate, $options);
    }

    private function bareKelid(): ChallengeEndpoint
    {
        $w = new GateWorld(pow: 200);

        return new ChallengeEndpoint($w->kelid);
    }

    private function post(ChallengeEndpoint $endpoint, string $raw, string $ip = '1.2.3.4', string $method = 'POST'): \TejaratShayan\Kelid\Http\HttpResult
    {
        return $endpoint->handleRequest(new PlainRequest($method, ['Content-Type' => 'application/json'], $ip, $raw, strlen($raw)));
    }

    /** @return iterable<string, array{string, string}> raw body, expected message */
    public static function invalidBodies(): iterable
    {
        yield 'array' => ['[]', 'JSON object expected'];
        yield 'list' => ['[1,2]', 'JSON object expected'];
        yield 'scalar' => ['5', 'JSON object expected'];
        yield 'string' => ['"x"', 'JSON object expected'];
        yield 'null' => ['null', 'JSON object expected'];
        yield 'no action' => ['{}', 'action is required'];
        yield 'empty action' => ['{"action":""}', 'action is required'];
        yield 'numeric action' => ['{"action":5}', 'action is required'];
        yield 'null action' => ['{"action":null}', 'action is required'];
        yield 'bad avoid' => ['{"action":"a","avoid":"nope"}', 'invalid avoid'];
        yield 'null avoid' => ['{"action":"a","avoid":null}', 'invalid avoid'];
        yield 'numeric avoid' => ['{"action":"a","avoid":5}', 'invalid avoid'];
        yield 'bad level' => ['{"action":"a","level":"nope"}', 'invalid level'];
        yield 'null level' => ['{"action":"a","level":null}', 'invalid level'];
        yield 'numeric deviceId' => ['{"action":"a","deviceId":5}', 'invalid deviceId'];
        yield 'empty deviceId' => ['{"action":"a","deviceId":""}', 'invalid deviceId'];
        yield 'null deviceId' => ['{"action":"a","deviceId":null}', 'invalid deviceId'];
        yield 'array deviceId' => ['{"action":"a","deviceId":["x"]}', 'invalid deviceId'];
        yield 'string accessible' => ['{"action":"a","accessible":"yes"}', 'invalid accessible'];
        yield 'int accessible' => ['{"action":"a","accessible":1}', 'invalid accessible'];
    }

    #[DataProvider('invalidBodies')]
    public function testItValidatesTheBodyAtTheTrustBoundary(string $raw, string $message): void
    {
        $result = $this->post($this->endpoint(), $raw);
        self::assertSame(400, $result->status);
        self::assertSame(['Cache-Control' => 'no-store'], $result->headers);
        self::assertSame(['error' => 'bad_request', 'message' => $message], $result->body);
    }

    public function testActionAndDeviceIdLengthLimitsCountUtf16Units(): void
    {
        $endpoint = $this->endpoint();
        self::assertSame(400, $this->post($endpoint, json_encode(['action' => str_repeat('a', 129)], JSON_THROW_ON_ERROR))->status);
        self::assertSame(400, $this->post($endpoint, json_encode(['action' => str_repeat("\u{1F600}", 65)], JSON_THROW_ON_ERROR))->status);
        self::assertSame(200, $this->post($endpoint, json_encode(['action' => str_repeat('a', 128)], JSON_THROW_ON_ERROR), '1.1.1.1')->status);
        self::assertSame(400, $this->post($endpoint, json_encode(['action' => 'a', 'deviceId' => str_repeat('d', 129)], JSON_THROW_ON_ERROR))->status);
        self::assertSame(200, $this->post($endpoint, json_encode(['action' => 'a', 'deviceId' => str_repeat('d', 128)], JSON_THROW_ON_ERROR), '1.1.1.2')->status);
    }

    public function testAnEmptyBodyIsAnEmptyObjectSoTheActionIsMissing(): void
    {
        $result = $this->post($this->endpoint(), '');
        self::assertSame(400, $result->status);
        self::assertSame('action is required', $result->body['message']);
    }

    public function testTheActionAllowListRefusesOtherActions(): void
    {
        $endpoint = $this->endpoint(options: new HttpOptions(actions: ['login']));
        self::assertSame('unknown action', $this->post($endpoint, '{"action":"other"}')->body['message']);
        $ok = $this->post($endpoint, '{"action":"login","avoid":"rotate"}');
        self::assertSame(200, $ok->status);
        self::assertSame(['Cache-Control' => 'no-store'], $ok->headers);
        self::assertNotSame('rotate', $ok->body['type']);
    }

    public function testASuccessfulChallengeHasTheWireFormatOfTheWebElement(): void
    {
        $result = $this->post($this->endpoint(), '{"action":"login"}');
        self::assertSame(200, $result->status);
        self::assertMatchesRegularExpression('/^[0-9a-f]{32}$/', (string) $result->body['id']);
        self::assertSame('captcha', $result->body['level']);
        self::assertArrayHasKey('pow', $result->body);
        self::assertArrayHasKey('issuedAt', $result->body);
        self::assertArrayHasKey('expiresAt', $result->body);
        self::assertSame($result->body, json_decode($result->json(), true, 512, JSON_THROW_ON_ERROR));
        self::assertSame('application/json; charset=utf-8', $result->responseHeaders()['Content-Type']);
    }

    public function testTheCheckboxLevelNeedsTheCheckboxOption(): void
    {
        $on = $this->endpoint(new GateWorld(pow: 200, checkbox: true));
        $ok = $this->post($on, '{"action":"login","level":"checkbox","deviceId":"dev-alice"}');
        self::assertSame(200, $ok->status);
        self::assertSame('checkbox', $ok->body['level']);
        self::assertArrayHasKey('pow', $ok->body);

        $off = $this->post($this->endpoint(), '{"action":"login","level":"checkbox"}');
        self::assertSame(400, $off->status);
        self::assertSame('bad_request', $off->body['error']);
        self::assertSame('The checkbox level is not enabled', $off->body['message']);
    }

    public function testAnAccessibleChallengeIsRefusedWhenNotEnabled(): void
    {
        $result = $this->post($this->endpoint(), '{"action":"login","accessible":true}');
        self::assertSame(400, $result->status);
        self::assertSame('Accessible challenges are disabled', $result->body['message']);
    }

    public function testTheGateRateLimitsIssuanceWith429AndRetryAfter(): void
    {
        $endpoint = $this->endpoint();
        $last = null;
        for ($i = 0; $i < 21; ++$i) {
            $last = $this->post($endpoint, '{"action":"login"}', '9.9.9.9');
        }
        self::assertNotNull($last);
        self::assertSame(429, $last->status);
        self::assertGreaterThan(0, (int) $last->headers['Retry-After']);
        self::assertSame('rate_limited', $last->body['error']);
        self::assertSame('no-store', $last->headers['Cache-Control']);
    }

    public function testABareKelidIsNotRateLimited(): void
    {
        $endpoint = $this->bareKelid();
        for ($i = 0; $i < 40; ++$i) {
            self::assertSame(200, $this->post($endpoint, '{"action":"login"}', '9.9.9.9')->status);
        }
    }

    public function testAStoreOutageIsA503WithRetryAfter(): void
    {
        $w = new GateWorld(pow: 200, limits: false);
        $w->store->down = true;
        $result = $this->post($this->endpoint($w), '{"action":"login"}');
        self::assertSame(503, $result->status);
        self::assertSame(['error' => 'unavailable', 'retryAfterSeconds' => 5], $result->body);
        self::assertSame(['Cache-Control' => 'no-store', 'Retry-After' => '5'], $result->headers);
    }

    public function testABusyGeneratorIsA429(): void
    {
        $kelid = new Kelid(new KelidOptions(
            secret: GateWorld::SECRET,
            store: new MemoryStore(),
            puzzleSource: static function (PuzzleType $type): GeneratedPuzzle {
                throw new BusyException('busy', 3);
            },
        ));
        $result = $this->post(new ChallengeEndpoint($kelid), '{"action":"login"}');
        self::assertSame(429, $result->status);
        self::assertSame(['error' => 'rate_limited', 'retryAfterSeconds' => 3], $result->body);
        self::assertSame('3', $result->headers['Retry-After']);
    }

    public function testAnUnexpectedErrorIsAPlain500WithoutDetailsAndIsReported(): void
    {
        $reported = [];
        $kelid = new Kelid(new KelidOptions(
            secret: GateWorld::SECRET,
            store: new MemoryStore(),
            puzzleSource: static function (PuzzleType $type): GeneratedPuzzle {
                throw new RuntimeException('secret internal detail /var/www/db.php');
            },
        ));
        $endpoint = new ChallengeEndpoint($kelid, new HttpOptions(onError: function (Throwable $e) use (&$reported): void {
            $reported[] = $e;
        }));
        $result = $this->post($endpoint, '{"action":"login"}');
        self::assertSame(500, $result->status);
        self::assertSame(['error' => 'internal'], $result->body);
        self::assertStringNotContainsString('secret', $result->json());
        self::assertCount(1, $reported);
    }

    public function testOnlyPostIsServed(): void
    {
        foreach (['GET', 'PUT', 'DELETE', 'OPTIONS', 'post'] as $method) {
            $result = $this->post($this->endpoint(), '{"action":"login"}', method: $method);
            self::assertSame(405, $result->status, $method);
            self::assertSame(['Cache-Control' => 'no-store', 'Allow' => 'POST'], $result->headers);
            self::assertSame(['error' => 'method_not_allowed'], $result->body);
        }
    }

    public function testAMalformedBodyIsA400(): void
    {
        foreach (['{bad', '{"action":', "\xFF\xFE", '{"action":"a"} trailing', str_repeat('[', 100) . str_repeat(']', 100)] as $raw) {
            $result = $this->post($this->endpoint(), $raw);
            self::assertSame(400, $result->status);
            self::assertSame(['error' => 'bad_request'], $result->body);
        }
    }

    public function testAnOversizedBodyIsA413WithoutBeingDecoded(): void
    {
        $endpoint = $this->endpoint(options: new HttpOptions(maxBodyBytes: 64));
        $big = json_encode(['action' => 'login', 'pad' => str_repeat('x', 256)], JSON_THROW_ON_ERROR);
        $byStream = $this->post($endpoint, $big);
        self::assertSame(413, $byStream->status);
        self::assertSame(['error' => 'payload_too_large'], $byStream->body);
        self::assertSame(['Cache-Control' => 'no-store'], $byStream->headers);
        // A larger announced Content-Length is refused before the body is looked at.
        $declared = $endpoint->handleRequest(new PlainRequest('POST', [], '1.2.3.4', '{}', 999_999));
        self::assertSame(413, $declared->status);
        // Exactly at the limit is fine.
        self::assertSame(200, $this->post($endpoint, '{"action":"login"}', '5.5.5.5')->status);
        // The default limit is 64 KiB.
        self::assertSame(65_536, (new HttpOptions())->maxBodyBytes);
    }

    public function testBodyDecoderKeepsAnEmptyArrayApartFromAnEmptyObject(): void
    {
        self::assertSame([], BodyDecoder::decode('', 10));
        self::assertSame([], BodyDecoder::decode('{}', 10));
        self::assertFalse(BodyDecoder::decode(' [] ', 10));
        self::assertSame([1], BodyDecoder::decode('[1]', 10));
        self::assertSame(['a' => 1], BodyDecoder::decode('{"a":1}', 10));
        self::assertNull(BodyDecoder::decode('null', 10));
    }

    public function testTheAddressComesFromTheConnectionAndForwardedForOnlyWithTrustProxy(): void
    {
        // Without trustProxy every request of the connection 10.0.0.1 shares one bucket, whatever the header says.
        $w = new GateWorld(pow: 200);
        $untrusted = new ChallengeEndpoint($w->gate);
        $last = null;
        for ($i = 0; $i < 21; ++$i) {
            $last = $untrusted->handleRequest(new PlainRequest('POST', ['X-Forwarded-For' => "6.6.6.{$i}"], '10.0.0.1', '{"action":"login"}'));
        }
        self::assertNotNull($last);
        self::assertSame(429, $last->status);

        // With trustProxy the right-most entry is the client, so another client is not limited.
        $trusted = new ChallengeEndpoint($w->gate, new HttpOptions(trustProxy: true));
        self::assertSame(200, $trusted->handleRequest(new PlainRequest('POST', ['X-Forwarded-For' => '6.6.6.6, 7.7.7.7'], '10.0.0.1', '{"action":"login"}'))->status);
    }

    public function testTheUserAgentReachesTheCheckboxContext(): void
    {
        $w = new GateWorld(pow: 200, checkbox: true);
        $endpoint = new ChallengeEndpoint($w->gate);
        $endpoint->handle(['action' => 'login', 'level' => 'checkbox', 'deviceId' => 'd'], new RequestInfo('203.0.113.7', 'UA-1'));
        $stored = null;
        foreach ($w->store->calls as $call) {
            if ($call[0] === 'set' && is_string($call[1]) && str_starts_with($call[1], 'challenge:')) {
                $stored = json_decode((string) $call[2], true, 16, JSON_THROW_ON_ERROR);
            }
        }
        self::assertIsArray($stored);
        self::assertIsArray($stored['soft']);
        self::assertCount(2, $stored['soft']);
        self::assertNotNull($stored['soft'][1]);
    }

    public function testKnownPuzzlesAreNotLeakedInTheResponse(): void
    {
        $result = $this->post($this->endpoint(), '{"action":"login"}');
        $json = $result->json();
        foreach (['answer', 'puzzleMac', 'shownAngle', 'tolerance', 'expected'] as $secret) {
            self::assertStringNotContainsString($secret, $json);
        }
        self::assertSame('slider', KnownPuzzles::source(PuzzleType::Slider)->type->value);
    }
}
