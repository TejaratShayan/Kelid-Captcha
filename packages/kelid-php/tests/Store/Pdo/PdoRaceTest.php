<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Pdo;

use PDO;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;
use TejaratShayan\Kelid\Tests\Store\Support\TestConnections;

/**
 * True multi-process races: N real PHP processes (own connections) released at the same instant
 * hit the same key. Exactly one getDel / NX winner, a window that never exceeds its limit, gapless
 * counters and a set that stops at its cap.
 */
final class PdoRaceTest extends TestCase
{
    private const PROCESSES = 8;

    private string $sqliteFile = '';

    protected function tearDown(): void
    {
        foreach (['', '-wal', '-shm', '-journal'] as $suffix) {
            if ($this->sqliteFile !== '' && is_file($this->sqliteFile . $suffix)) {
                unlink($this->sqliteFile . $suffix);
            }
        }
    }

    /** @return iterable<string, array{string}> */
    public static function backends(): iterable
    {
        yield 'sqlite file' => ['sqlite'];
        yield 'postgresql' => ['pgsql'];
        yield 'mysql' => ['mysql'];
    }

    #[DataProvider('backends')]
    public function testGetDelHasExactlyOneWinner(string $backend): void
    {
        $this->prepare($backend);
        $key = $this->key();
        $this->store($backend)->set($key, 'secret', 60);
        $results = $this->race($backend, 'getdel', $key, 1);
        $values = array_merge(...$results);
        self::assertCount(self::PROCESSES, $values);
        self::assertCount(1, array_filter($values, static fn(mixed $v): bool => $v === 'secret'));
        self::assertCount(self::PROCESSES - 1, array_filter($values, static fn(mixed $v): bool => $v === null));
    }

    #[DataProvider('backends')]
    public function testSetNxHasExactlyOneWinner(string $backend): void
    {
        $this->prepare($backend);
        $key = $this->key();
        $values = array_merge(...$this->race($backend, 'nx', $key, 1));
        self::assertCount(1, array_filter($values, static fn(mixed $v): bool => $v === true));
        self::assertCount(self::PROCESSES - 1, array_filter($values, static fn(mixed $v): bool => $v === false));
    }

    #[DataProvider('backends')]
    public function testWindowNeverExceedsItsLimitAcrossProcesses(string $backend): void
    {
        $this->prepare($backend);
        $key = $this->key();
        $values = array_merge(...$this->race($backend, 'hit', $key, 5));
        self::assertCount(self::PROCESSES * 5, $values);
        self::assertCount(10, array_filter($values, static fn(mixed $v): bool => $v === true));
    }

    #[DataProvider('backends')]
    public function testCounterIsGaplessAcrossProcesses(string $backend): void
    {
        $this->prepare($backend);
        $key = $this->key();
        $values = array_merge(...$this->race($backend, 'incr', $key, 10));
        sort($values);
        self::assertSame(range(1, self::PROCESSES * 10), $values);
        self::assertSame((string) (self::PROCESSES * 10), $this->store($backend)->get($key));
    }

    #[DataProvider('backends')]
    public function testDistinctSetStopsAtItsCapAcrossProcesses(string $backend): void
    {
        $this->prepare($backend);
        $key = $this->key();
        $this->race($backend, 'distinct', $key, 4);
        self::assertSame(7, $this->store($backend)->distinctCount($key));
    }

    private function key(): string
    {
        return 'race' . bin2hex(random_bytes(8));
    }

    private function prepare(string $backend): void
    {
        if ($backend === 'sqlite') {
            if (!\extension_loaded('pdo_sqlite')) {
                self::markTestSkipped('pdo_sqlite is not available.');
            }
            $this->sqliteFile = sys_get_temp_dir() . '/kelid-race-' . bin2hex(random_bytes(6)) . '.sqlite';
            putenv('KELID_RACE_SQLITE=' . $this->sqliteFile);
            PdoStore::migrate(new PDO('sqlite:' . $this->sqliteFile));

            return;
        }
        $pdo = TestConnections::pdo($backend);
        if ($pdo === null) {
            self::markTestSkipped('Set KELID_TEST_' . strtoupper($backend) . '_DSN to run this race test.');
        }
        PdoStore::migrate($pdo);
    }

    private function store(string $backend): PdoStore
    {
        $pdo = $backend === 'sqlite' ? new PDO('sqlite:' . $this->sqliteFile) : TestConnections::pdo($backend);
        \assert($pdo instanceof PDO);

        return new PdoStore($pdo);
    }

    /**
     * Spawns the workers, releases them together and returns each worker's decoded JSON list.
     *
     * @return list<list<mixed>>
     */
    private function race(string $backend, string $mode, string $key, int $repeat): array
    {
        $script = \dirname(__DIR__) . '/Support/race-worker.php';
        $startAt = microtime(true) + 2.0;
        $procs = [];
        for ($i = 0; $i < self::PROCESSES; ++$i) {
            $process = proc_open(
                [PHP_BINARY, $script, $backend, $mode, $key, sprintf('%.6F', $startAt), (string) $repeat],
                [1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
                $pipes,
            );
            self::assertIsResource($process);
            $procs[] = [$process, $pipes];
        }
        $results = [];
        foreach ($procs as [$process, $pipes]) {
            $stdout = (string) stream_get_contents($pipes[1]);
            $stderr = (string) stream_get_contents($pipes[2]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            $code = proc_close($process);
            self::assertSame(0, $code, 'worker failed: ' . $stderr);
            $decoded = json_decode($stdout, true, 512, JSON_THROW_ON_ERROR);
            self::assertIsArray($decoded);
            $results[] = array_values($decoded);
        }

        return $results;
    }
}
