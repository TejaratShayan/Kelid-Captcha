<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use LogicException;
use RuntimeException;

/** Runs the Node helper scripts of tools/ from the tests; every caller skips when Node is missing. */
final class NodeTool
{
    private function __construct() {}

    /** Path to a Node binary, or null (tests then skip). */
    public static function binary(): ?string
    {
        static $found = false;
        if ($found === false) {
            $found = null;
            foreach (['node', 'nodejs'] as $candidate) {
                $out = [];
                $code = 1;
                @exec(escapeshellarg($candidate) . ' --version 2>&1', $out, $code);
                if ($code === 0 && isset($out[0]) && str_starts_with($out[0], 'v')) {
                    $found = $candidate;
                    break;
                }
            }
        }

        return $found;
    }

    /** Is the built Node library (packages/kelid/dist) there? */
    public static function nodeLibraryBuilt(): bool
    {
        return is_file(self::packages() . '/kelid/dist/index.js');
    }

    /** Is the built web package (packages/web/dist) there? */
    public static function webLibraryBuilt(): bool
    {
        return is_file(self::packages() . '/web/dist/client.js');
    }

    public static function toolsDir(): string
    {
        return \dirname(__DIR__, 2) . '/tools';
    }

    private static function packages(): string
    {
        return \dirname(__DIR__, 3);
    }

    /**
     * @param list<string> $args
     *
     * @return array{int, string, string} exit code, stdout, stderr
     */
    public static function run(string $script, array $args = [], string $stdin = ''): array
    {
        $node = self::binary();
        if ($node === null) {
            throw new LogicException('Node is not available');
        }
        $process = proc_open([$node, self::toolsDir() . '/' . $script, ...$args], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        if (!\is_resource($process)) {
            throw new RuntimeException('Could not start Node');
        }
        fwrite($pipes[0], $stdin);
        fclose($pipes[0]);
        $stdout = (string) stream_get_contents($pipes[1]);
        $stderr = (string) stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);

        return [proc_close($process), $stdout, $stderr];
    }
}
