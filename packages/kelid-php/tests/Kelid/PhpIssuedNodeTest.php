<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Tests\Support\NodeTool;

/**
 * The reverse of NodeInteropTest: challenges issued by the PHP library verify in the real Node
 * library with the same secret, and Node reaches PHP's verdicts and events (tools/issue-php.php and
 * tools/check-php-issued.mjs). Skipped when Node or its built library is missing.
 */
final class PhpIssuedNodeTest extends TestCase
{
    protected function setUp(): void
    {
        if (NodeTool::binary() === null) {
            self::markTestSkipped('Node is not available.');
        }
        if (!NodeTool::nodeLibraryBuilt()) {
            self::markTestSkipped('The Node library is not built (npm run build -w @tejaratshayan/kelid).');
        }
    }

    public function testNodeAgreesWithTheCommittedPhpIssuedFixture(): void
    {
        $fixture = NodeTool::toolsDir() . '/../tests/Fixtures/php-issued.json';
        self::assertFileExists($fixture, 'run `php tools/issue-php.php` to create the fixture');
        [$code, $stdout, $stderr] = NodeTool::run('check-php-issued.mjs', [$fixture]);
        self::assertSame(0, $code, $stdout . $stderr);
        self::assertStringContainsString('Node agrees with PHP', $stdout);
    }

    public function testFreshlyIssuedChallengesVerifyInNode(): void
    {
        $file = sys_get_temp_dir() . '/kelid-php-issued-' . bin2hex(random_bytes(6)) . '.json';
        try {
            $issue = proc_open(
                [PHP_BINARY, NodeTool::toolsDir() . '/issue-php.php', $file, '--quick'],
                [1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
                $pipes,
            );
            self::assertIsResource($issue);
            $out = (string) stream_get_contents($pipes[1]) . (string) stream_get_contents($pipes[2]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            self::assertSame(0, proc_close($issue), $out);

            [$code, $stdout, $stderr] = NodeTool::run('check-php-issued.mjs', [$file]);
            self::assertSame(0, $code, $stdout . $stderr);
            self::assertStringContainsString('Node agrees with PHP', $stdout);
        } finally {
            if (is_file($file)) {
                unlink($file);
            }
        }
    }
}
