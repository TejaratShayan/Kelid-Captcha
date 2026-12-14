<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Http;

use LogicException;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Gate\GateChallengeRequest;
use TejaratShayan\Kelid\Gate\GateRequest;
use TejaratShayan\Kelid\Gate\NoSolution;
use TejaratShayan\Kelid\Http\GateGuard;
use TejaratShayan\Kelid\Http\HttpOptions;
use TejaratShayan\Kelid\Http\PlainRequest;
use TejaratShayan\Kelid\Http\RequestInfo;
use TejaratShayan\Kelid\Risk\ClientSignals;
use TejaratShayan\Kelid\Risk\RiskLevel;
use TejaratShayan\Kelid\Risk\RiskOutcome;
use TejaratShayan\Kelid\Tests\Support\GateWorld;

final class GateGuardTest extends TestCase
{
    private const SIGNALS = ['deviceId' => 'web-dev', 'jsOk' => true, 'fillTimeMs' => 4000];

    private function guard(GateWorld $w): GateGuard
    {
        return new GateGuard($w->gate, 'send-sms', Level::Captcha, 1, keys: static fn(array $body): array => ['account' => 'a']);
    }

    public function testItAnswers403UntilAValidSolutionArrivesThenAllows(): void
    {
        $w = new GateWorld();
        $guard = $this->guard($w);
        $info = new RequestInfo('8.8.8.8', 'Mozilla/5.0 Chrome');
        $first = $guard->check(['kelidSignals' => self::SIGNALS], $info);
        self::assertFalse($first->isAllowed());
        self::assertNotNull($first->response);
        self::assertSame(403, $first->response->status);
        self::assertSame(['error' => 'challenge_required', 'level' => 'captcha', 'action' => 'send-sms'], $first->response->body);
        self::assertSame(['Cache-Control' => 'no-store'], $first->response->headers);

        $challenge = $w->gate->challenge(new GateChallengeRequest('send-sms', '8.8.8.8', 'web-dev'));
        $w->advance(5000);
        $second = $guard->check(['kelidSignals' => self::SIGNALS, 'kelid' => $w->solver->solve($challenge)], $info);
        self::assertTrue($second->isAllowed());
        self::assertNotNull($second->result);
        self::assertSame(RiskLevel::Captcha, $second->result->level);
        self::assertNotNull($second->request);
        $w->gate->recordOutcome($second->request, RiskOutcome::Success);
    }

    public function testABlockedAddressGets429WithRetryAfter(): void
    {
        $w = new GateWorld();
        $guard = new GateGuard($w->gate, 'login', keys: static fn(array $body): array => ['account' => 'alice', 'subject' => 'alice']);
        $info = new RequestInfo('203.0.113.7', GateWorld::BROWSER);
        $signals = ['kelidSignals' => ['deviceId' => 'dev-alice', 'jsOk' => true, 'fillTimeMs' => 4000]];
        self::assertTrue($guard->check($signals, $info)->isAllowed());
        for ($i = 0; $i < 7; ++$i) {
            $w->gate->recordOutcome(GateWorld::request(), RiskOutcome::Failure);
        }
        $blocked = $guard->check($signals, $info);
        self::assertNotNull($blocked->response);
        self::assertSame(429, $blocked->response->status);
        self::assertSame('300', $blocked->response->headers['Retry-After']);
        self::assertSame(['error' => 'blocked', 'retryAfterSeconds' => 300], $blocked->response->body);
    }

    public function testASolutionThatIsNullIsJudgedNotTreatedAsAbsent(): void
    {
        $w = new GateWorld();
        $outcome = $this->guard($w)->check(['kelidSignals' => self::SIGNALS, 'kelid' => null], new RequestInfo('8.8.8.8', 'UA'));
        self::assertNotNull($outcome->response);
        self::assertSame('invalid', $outcome->response->body['reason']);
    }

    public function testCustomExtractorsAndACostFunctionAreUsed(): void
    {
        $w = new GateWorld();
        $seen = [];
        $guard = new GateGuard(
            $w->gate,
            'transfer',
            minLevel: Level::Captcha,
            cost: static fn(array $body): int|float => (float) $body['amount'] > 100 ? 2 : 1,
            keys: static fn(array $body): array => ['account' => (string) $body['user'], 'subject' => (string) $body['to']],
            solution: static function (array $body) use (&$seen): mixed {
                $seen[] = $body;

                return NoSolution::Absent;
            },
            signals: static fn(array $body): ClientSignals => new ClientSignals(deviceId: 'custom-dev', jsOk: true, fillTimeMs: 4000),
        );
        $outcome = $guard->check(['user' => 'u1', 'to' => 'u2', 'amount' => '500'], new RequestInfo('1.2.3.4', 'UA'));
        self::assertFalse($outcome->isAllowed());
        self::assertCount(1, $seen);
        self::assertNotNull($outcome->request);
        self::assertSame('u1', $outcome->request->keys->account);
        self::assertSame('u2', $outcome->request->keys->subject);
        self::assertSame(2, $outcome->request->cost);
        self::assertSame('custom-dev', $outcome->request->signals?->deviceId);
        self::assertSame(Level::Captcha, $outcome->request->minLevel);
    }

    public function testAnErrorThatIsNotARefusalPropagates(): void
    {
        $w = new GateWorld();
        $guard = new GateGuard($w->gate, 'login', keys: static function (array $body): array {
            throw new LogicException('bug in the application');
        });
        $this->expectException(LogicException::class);
        $guard->check([], new RequestInfo('1.2.3.4'));
    }

    public function testCheckRequestDecodesTheBodyWithinTheLimitAndUsesTheAddressRules(): void
    {
        $w = new GateWorld();
        $guard = new GateGuard($w->gate, 'login', Level::Captcha);
        $raw = json_encode(['kelidSignals' => self::SIGNALS], JSON_THROW_ON_ERROR);
        $request = new PlainRequest('POST', ['Content-Type' => 'application/json', 'X-Forwarded-For' => '1.1.1.1, 4.4.4.4', 'User-Agent' => 'UA'], '10.0.0.1', $raw, strlen($raw));
        $outcome = $guard->checkRequest($request, new HttpOptions(trustProxy: true));
        self::assertNotNull($outcome->request);
        self::assertSame('4.4.4.4', $outcome->request->keys->ip);
        self::assertSame('UA', $outcome->request->userAgent);
        self::assertSame('web-dev', $outcome->request->signals?->deviceId);

        $untrusted = $guard->checkRequest($request, new HttpOptions());
        self::assertNotNull($untrusted->request);
        self::assertSame('10.0.0.1', $untrusted->request->keys->ip);
    }

    public function testCheckRequestAnswers413And400WithoutReachingTheGate(): void
    {
        $w = new GateWorld();
        $guard = new GateGuard($w->gate, 'login', Level::Captcha);
        $options = new HttpOptions(maxBodyBytes: 32);
        $big = str_repeat('x', 100);
        $tooLarge = $guard->checkRequest(new PlainRequest('POST', ['Content-Type' => 'application/json'], '1.2.3.4', '{"a":"' . $big . '"}'), $options);
        self::assertSame(413, $tooLarge->response?->status);
        $declared = $guard->checkRequest(new PlainRequest('POST', ['Content-Type' => 'application/json'], '1.2.3.4', '{}', 5000), $options);
        self::assertSame(413, $declared->response?->status);
        $malformed = $guard->checkRequest(new PlainRequest('POST', ['Content-Type' => 'application/json'], '1.2.3.4', '{bad'));
        self::assertSame(400, $malformed->response?->status);
        self::assertSame([], $w->store->calls);
    }

    public function testCheckRequestTakesAFrameworkParsedBodyAndIgnoresNonJsonRawBodies(): void
    {
        $w = new GateWorld();
        $guard = new GateGuard($w->gate, 'login', Level::Captcha);
        $form = new PlainRequest('POST', ['Content-Type' => 'application/x-www-form-urlencoded'], '1.2.3.4', 'a=1&b=2');
        $outcome = $guard->checkRequest($form);
        self::assertSame(403, $outcome->response?->status);
        $parsed = $guard->checkRequest($form, null, ['kelidSignals' => self::SIGNALS]);
        self::assertSame('web-dev', $parsed->request?->signals?->deviceId);
    }

    public function testTheDefaultSolutionIsTheKelidFieldOfTheBody(): void
    {
        $w = new GateWorld();
        $guard = new GateGuard($w->gate, 'login', Level::Captcha);
        $info = new RequestInfo('203.0.113.7', GateWorld::BROWSER);
        $absent = $guard->check([], $info);
        self::assertInstanceOf(GateRequest::class, $absent->request);
        self::assertFalse($absent->request->hasSolution());
        $present = $guard->check(['kelid' => ['id' => 'x']], $info);
        self::assertNotNull($present->request);
        self::assertTrue($present->request->hasSolution());
    }
}
