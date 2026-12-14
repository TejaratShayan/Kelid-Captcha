<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Kelid;

use PDO;
use PHPUnit\Framework\TestCase;
use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;
use TejaratShayan\Kelid\Tests\Support\KelidWorld;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;

/**
 * Single use under parallel redeem across real processes: N PHP workers, each with its own
 * connection to one SQLite file, verify the same solution at the same instant. Exactly one succeeds.
 */
final class KelidRaceTest extends TestCase
{
    private const PROCESSES = 8;

    private string $file = '';

    private string $solutionFile = '';

    protected function tearDown(): void
    {
        foreach (['', '-wal', '-shm', '-journal'] as $suffix) {
            if ($this->file !== '' && is_file($this->file . $suffix)) {
                unlink($this->file . $suffix);
            }
        }
        if ($this->solutionFile !== '' && is_file($this->solutionFile)) {
            unlink($this->solutionFile);
        }
    }

    public function testExactlyOneOfManyProcessesRedeemsASolution(): void
    {
        if (!\extension_loaded('pdo_sqlite')) {
            self::markTestSkipped('pdo_sqlite is not available.');
        }
        $this->file = sys_get_temp_dir() . '/kelid-verify-race-' . bin2hex(random_bytes(6)) . '.sqlite';
        $this->solutionFile = $this->file . '.json';
        PdoStore::migrate(new PDO('sqlite:' . $this->file));

        // Issued with the wall clock (the workers use it too); the known puzzle answers by a person.
        $issuer = new Kelid(new KelidOptions(
            KelidWorld::SECRET,
            new PdoStore(new PDO('sqlite:' . $this->file), 'kelid_kv', null, null, 0),
            powDifficulty: 100,
            minSolveMs: 0,
            puzzleSource: static fn(PuzzleType $type) => KnownPuzzles::source($type),
        ));
        $challenge = $issuer->challenge(new ChallengeRequest('login', type: PuzzleType::Icons));
        $solution = (new KnownPuzzles())->solve($challenge);
        file_put_contents($this->solutionFile, json_encode($solution, JSON_THROW_ON_ERROR));

        $script = __DIR__ . '/Support/verify-worker.php';
        $startAt = microtime(true) + 2.0;
        $procs = [];
        for ($i = 0; $i < self::PROCESSES; ++$i) {
            $process = proc_open(
                [PHP_BINARY, $script, $this->file, $this->solutionFile, sprintf('%.6F', $startAt), 'login', KelidWorld::SECRET],
                [1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
                $pipes,
            );
            self::assertIsResource($process);
            $procs[] = [$process, $pipes];
        }
        $verdicts = [];
        foreach ($procs as [$process, $pipes]) {
            $stdout = (string) stream_get_contents($pipes[1]);
            $stderr = (string) stream_get_contents($pipes[2]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            self::assertSame(0, proc_close($process), 'worker failed: ' . $stderr);
            /** @var array{ok: bool, reason: string|null} $decoded */
            $decoded = json_decode($stdout, true, 8, JSON_THROW_ON_ERROR);
            $verdicts[] = $decoded;
        }
        self::assertCount(self::PROCESSES, $verdicts);
        self::assertCount(1, array_filter($verdicts, static fn(array $v): bool => $v['ok']));
        foreach ($verdicts as $verdict) {
            if (!$verdict['ok']) {
                self::assertSame('expired', $verdict['reason']);
            }
        }
    }
}
