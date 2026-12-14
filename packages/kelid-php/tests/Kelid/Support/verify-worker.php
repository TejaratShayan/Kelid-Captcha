<?php

declare(strict_types=1);

/**
 * Worker process of KelidRaceTest: verifies one solution against a shared SQLite file store.
 * Usage: php verify-worker.php <sqliteFile> <solutionJsonFile> <startAtUnixSeconds> <action> <secret>
 * Prints one JSON object {ok, reason}.
 */

use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;

require \dirname(__DIR__, 3) . '/vendor/autoload.php';

[, $file, $solutionFile, $startAt, $action, $secret] = $argv + [null, '', '', '0', 'login', ''];

$solution = json_decode((string) file_get_contents($solutionFile), true, 64, JSON_THROW_ON_ERROR);
$store = new PdoStore(new PDO('sqlite:' . $file), 'kelid_kv', null, null, 0);
$kelid = new Kelid(new KelidOptions($secret, $store, powDifficulty: 100, minSolveMs: 0));

// Start barrier: every worker is connected and spins until the same instant.
while (microtime(true) < (float) $startAt) {
}
$verdict = $kelid->verify($solution, new VerifyContext($action));
echo json_encode(['ok' => $verdict->ok, 'reason' => $verdict->reason?->value], JSON_THROW_ON_ERROR);
