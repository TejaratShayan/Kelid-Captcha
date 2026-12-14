<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Http\Psr;

use FilesystemIterator;
use Nyholm\Psr7\Factory\Psr17Factory;
use PHPUnit\Framework\TestCase;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use SplFileInfo;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Gate\GateChallengeRequest;
use TejaratShayan\Kelid\Gate\GateResult;
use TejaratShayan\Kelid\Http\ChallengeEndpoint;
use TejaratShayan\Kelid\Http\GateGuard;
use TejaratShayan\Kelid\Http\HttpOptions;
use TejaratShayan\Kelid\Http\Psr\ChallengeHandler;
use TejaratShayan\Kelid\Http\Psr\GateMiddleware;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Tests\Support\GateWorld;

final class PsrIntegrationTest extends TestCase
{
    private Psr17Factory $factory;

    protected function setUp(): void
    {
        $this->factory = new Psr17Factory();
    }

    /** @param array<string, string> $headers */
    private function request(string $method, string $body, array $headers = ['Content-Type' => 'application/json'], string $remote = '5.5.5.5'): ServerRequestInterface
    {
        $request = $this->factory->createServerRequest($method, 'https://example.test/kelid/challenge', ['REMOTE_ADDR' => $remote])
            ->withBody($this->factory->createStream($body));
        foreach ($headers as $name => $value) {
            $request = $request->withHeader($name, $value);
        }

        return $request;
    }

    /** @return array<string, mixed> */
    private function json(ResponseInterface $response): array
    {
        $decoded = json_decode((string) $response->getBody(), true, 512, JSON_THROW_ON_ERROR);
        self::assertIsArray($decoded);

        return $decoded;
    }

    private function handler(?GateWorld $w = null, ?HttpOptions $options = null): ChallengeHandler
    {
        $w ??= new GateWorld(pow: 200);

        return new ChallengeHandler(new ChallengeEndpoint($w->gate, $options), $this->factory, $this->factory);
    }

    public function testTheChallengeHandlerServesPostAndRejectsOtherMethodsAndBadBodies(): void
    {
        $handler = $this->handler(options: new HttpOptions(actions: ['login'], trustProxy: true));
        $get = $handler->handle($this->request('GET', ''));
        self::assertSame(405, $get->getStatusCode());
        self::assertSame('POST', $get->getHeaderLine('Allow'));

        $bad = $handler->handle($this->request('POST', '{bad'));
        self::assertSame(400, $bad->getStatusCode());

        $ok = $handler->handle($this->request('POST', '{"action":"login"}', ['Content-Type' => 'application/json', 'X-Forwarded-For' => '1.1.1.1, 4.4.4.4']));
        self::assertSame(200, $ok->getStatusCode());
        self::assertSame('no-store', $ok->getHeaderLine('Cache-Control'));
        self::assertSame('application/json; charset=utf-8', $ok->getHeaderLine('Content-Type'));
        $challenge = $this->json($ok);
        self::assertMatchesRegularExpression('/^[0-9a-f]{32}$/', (string) $challenge['id']);
        self::assertSame('captcha', $challenge['level']);

        $unknown = $handler->handle($this->request('POST', '{"action":"other"}'));
        self::assertSame(400, $unknown->getStatusCode());
        self::assertSame('unknown action', $this->json($unknown)['message']);
    }

    public function testAnOversizedBodyIsRefusedBeforeItIsDecodedAndTheStreamIsLeftRewound(): void
    {
        $handler = $this->handler(options: new HttpOptions(maxBodyBytes: 64));
        $big = json_encode(['action' => 'login', 'pad' => str_repeat('x', 256)], JSON_THROW_ON_ERROR);
        $response = $handler->handle($this->request('POST', $big));
        self::assertSame(413, $response->getStatusCode());
        self::assertSame(['error' => 'payload_too_large'], $this->json($response));

        $small = $this->request('POST', '{"action":"login"}');
        self::assertSame(200, $handler->handle($small)->getStatusCode());
        self::assertSame('{"action":"login"}', (string) $small->getBody(), 'the body can be read again by the next handler');
    }

    public function testTheForwardedHeaderIsHonouredOnlyWithTrustProxy(): void
    {
        $w = new GateWorld(pow: 200);
        $untrusted = $this->handler($w);
        $last = null;
        for ($i = 0; $i < 21; ++$i) {
            $last = $untrusted->handle($this->request('POST', '{"action":"login"}', ['Content-Type' => 'application/json', 'X-Forwarded-For' => "6.6.6.{$i}"]));
        }
        self::assertNotNull($last);
        self::assertSame(429, $last->getStatusCode());
        self::assertGreaterThan(0, (int) $last->getHeaderLine('Retry-After'));
    }

    private function middleware(GateWorld $w, bool $record = false): GateMiddleware
    {
        $guard = new GateGuard($w->gate, 'send-sms', Level::Captcha, 1, keys: static fn(array $body): array => ['account' => 'a']);

        return new GateMiddleware($guard, $this->factory, $this->factory, new HttpOptions(trustProxy: true), $record);
    }

    private function terminal(?ServerRequestInterface &$seen, int $status = 200): RequestHandlerInterface
    {
        return new class ($this->factory, $seen, $status) implements RequestHandlerInterface {
            public function __construct(private readonly Psr17Factory $factory, private ?ServerRequestInterface &$seen, private readonly int $status) {}

            public function handle(ServerRequestInterface $request): ResponseInterface
            {
                $this->seen = $request;

                return $this->factory->createResponse($this->status);
            }
        };
    }

    public function testTheMiddlewareAnswers403UntilAValidSolutionThenSetsTheRequestAttribute(): void
    {
        $w = new GateWorld();
        $middleware = $this->middleware($w);
        $signals = ['deviceId' => 'web-dev', 'jsOk' => true, 'fillTimeMs' => 4000];
        $headers = ['Content-Type' => 'application/json', 'User-Agent' => 'Mozilla/5.0 Chrome', 'X-Forwarded-For' => '8.8.8.8'];
        $seen = null;

        $first = $middleware->process($this->request('POST', json_encode(['kelidSignals' => $signals], JSON_THROW_ON_ERROR), $headers), $this->terminal($seen));
        self::assertNull($seen, 'the route handler must not run');
        self::assertSame(403, $first->getStatusCode());
        self::assertSame(['error' => 'challenge_required', 'level' => 'captcha', 'action' => 'send-sms'], $this->json($first));

        $challenge = $w->gate->challenge(new GateChallengeRequest('send-sms', '8.8.8.8', 'web-dev'));
        $w->advance(5000);
        $body = json_encode(['kelidSignals' => $signals, 'kelid' => $w->solver->solve($challenge)], JSON_THROW_ON_ERROR);
        $second = $middleware->process($this->request('POST', $body, $headers), $this->terminal($seen));
        self::assertSame(200, $second->getStatusCode());
        self::assertNotNull($seen);
        $result = $seen->getAttribute('kelid');
        self::assertInstanceOf(GateResult::class, $result);
        self::assertSame(RiskLevel::Captcha, $result->level);
    }

    public function testTheMiddlewareReadsAFrameworkParsedBody(): void
    {
        $w = new GateWorld();
        $middleware = $this->middleware($w);
        $seen = null;
        $request = $this->request('POST', '', ['Content-Type' => 'application/x-www-form-urlencoded', 'X-Forwarded-For' => '8.8.8.8'])
            ->withParsedBody(['kelidSignals' => ['deviceId' => 'form-dev', 'jsOk' => true]]);
        $response = $middleware->process($request, $this->terminal($seen));
        self::assertSame(403, $response->getStatusCode());
        $stored = array_values(array_filter($w->store->calls, static fn(array $call): bool => $call[0] === 'windowAdd'));
        self::assertNotSame([], $stored);
    }

    public function testTheMiddlewareRefusesOversizedAndMalformedBodiesWithoutTouchingTheGate(): void
    {
        $w = new GateWorld();
        $guard = new GateGuard($w->gate, 'login');
        $middleware = new GateMiddleware($guard, $this->factory, $this->factory, new HttpOptions(maxBodyBytes: 16));
        $seen = null;
        self::assertSame(413, $middleware->process($this->request('POST', str_repeat('x', 100)), $this->terminal($seen))->getStatusCode());
        self::assertSame(400, $middleware->process($this->request('POST', '{bad'), $this->terminal($seen))->getStatusCode());
        self::assertNull($seen);
        self::assertSame([], $w->store->calls);
    }

    public function testRecordOutcomeReportsFromTheResponseStatus(): void
    {
        $w = new GateWorld();
        $guard = new GateGuard($w->gate, 'login', keys: static fn(array $body): array => ['account' => 'alice', 'subject' => 'alice']);
        $middleware = new GateMiddleware($guard, $this->factory, $this->factory, new HttpOptions(), true);
        $body = json_encode(['kelidSignals' => ['deviceId' => 'dev-alice', 'jsOk' => true, 'fillTimeMs' => 4000]], JSON_THROW_ON_ERROR);
        $seen = null;
        $ctx = $this->request('POST', $body, ['Content-Type' => 'application/json', 'User-Agent' => GateWorld::BROWSER], '203.0.113.7');
        $middleware->process($ctx, $this->terminal($seen, 401));
        $middleware->process($ctx, $this->terminal($seen, 422));
        $middleware->process($ctx, $this->terminal($seen, 200));
        self::assertSame(2, $w->risk->failuresSince(new \TejaratShayan\Kelid\Risk\RiskKeys('203.0.113.7', 'alice'), null, 0));
    }

    public function testNothingOutsideTheHttpPsrNamespaceReferencesAPsrPackage(): void
    {
        $root = dirname(__DIR__, 3) . '/src';
        $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
        $checked = 0;
        foreach ($files as $file) {
            if (!$file instanceof SplFileInfo || $file->getExtension() !== 'php') {
                continue;
            }
            $path = str_replace('\\', '/', $file->getPathname());
            if (str_contains($path, '/src/Http/Psr/')) {
                continue;
            }
            ++$checked;
            self::assertDoesNotMatchRegularExpression('/\bPsr\\\\|psr\/http/i', (string) file_get_contents($path), $path);
        }
        self::assertGreaterThan(50, $checked);
    }
}
