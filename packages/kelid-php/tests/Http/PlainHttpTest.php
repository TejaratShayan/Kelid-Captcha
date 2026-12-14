<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Http;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Http\HttpResult;
use TejaratShayan\Kelid\Http\PlainHttp;
use TejaratShayan\Kelid\Http\PlainRequest;

final class PlainHttpTest extends TestCase
{
    private string $file;

    protected function setUp(): void
    {
        $this->file = (string) tempnam(sys_get_temp_dir(), 'kelid-body');
    }

    protected function tearDown(): void
    {
        @unlink($this->file);
    }

    public function testItBuildsTheRequestFromServerVariables(): void
    {
        file_put_contents($this->file, '{"action":"login"}');
        $request = PlainHttp::fromGlobals(65_536, [
            'REQUEST_METHOD' => 'post',
            'REMOTE_ADDR' => '203.0.113.9',
            'HTTP_X_FORWARDED_FOR' => '1.1.1.1, 2.2.2.2',
            'HTTP_USER_AGENT' => 'UA/1',
            'CONTENT_TYPE' => 'application/json',
            'CONTENT_LENGTH' => '18',
            'SERVER_PORT' => 443,
        ], $this->file);
        self::assertSame('POST', $request->method);
        self::assertSame('203.0.113.9', $request->remoteAddr);
        self::assertSame('1.1.1.1, 2.2.2.2', $request->header('X-Forwarded-For'));
        self::assertSame('UA/1', $request->header('user-agent'));
        self::assertTrue($request->isJson());
        self::assertSame('{"action":"login"}', $request->body);
        self::assertSame(18, $request->declaredLength);
    }

    public function testTheBodyIsReadWithABoundAndAnOversizedContentLengthIsNotRead(): void
    {
        file_put_contents($this->file, str_repeat('x', 1000));
        $bounded = PlainHttp::fromGlobals(10, ['REQUEST_METHOD' => 'POST'], $this->file);
        self::assertSame(11, strlen($bounded->body), 'at most the limit plus one byte is read');
        self::assertNull($bounded->declaredLength);

        $declared = PlainHttp::fromGlobals(10, ['REQUEST_METHOD' => 'POST', 'CONTENT_LENGTH' => '1000'], $this->file);
        self::assertSame('', $declared->body);
        self::assertSame(1000, $declared->declaredLength);
    }

    public function testAJunkContentLengthIsIgnoredAndMissingVariablesGetSafeDefaults(): void
    {
        $request = PlainHttp::fromGlobals(100, ['CONTENT_LENGTH' => '12abc'], $this->file);
        self::assertNull($request->declaredLength);
        self::assertSame('GET', $request->method);
        self::assertNull($request->remoteAddr);
        self::assertSame('', $request->body);
    }

    public function testEmitWritesTheJsonBody(): void
    {
        ob_start();
        PlainHttp::emit(new HttpResult(200, ['Cache-Control' => 'no-store'], ['error' => 'x', 'n' => 1.0]));
        self::assertSame('{"error":"x","n":1}', ob_get_clean());
    }

    public function testRequestHeadersAreCaseInsensitiveAndRepeatedLinesAreJoined(): void
    {
        $request = new PlainRequest('POST', ['X-Forwarded-For' => ['1.1.1.1', '2.2.2.2'], 'x-forwarded-for ' => '3.3.3.3'], null);
        self::assertSame('1.1.1.1,2.2.2.2', $request->header('x-forwarded-for'));
    }
}
