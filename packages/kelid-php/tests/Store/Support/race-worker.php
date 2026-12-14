<?php

declare(strict_types=1);

/**
 * Worker process of the multi-process race tests (see PdoRaceTest).
 * Usage: php race-worker.php <backend> <mode> <key> <startAtUnixSeconds> <repeat>
 * Prints one JSON object. Connection settings come from the environment (KELID_TEST_*_DSN, or
 * KELID_RACE_SQLITE for the SQLite file).
 */

use TejaratShayan\Kelid\Store\Pdo\PdoStore;
use TejaratShayan\Kelid\Tests\Store\Support\TestConnections;

require \dirname(__DIR__, 3) . '/vendor/autoload.php';

[, $backend, $mode, $key, $startAt, $repeat] = $argv + [null, '', '', '', '0', '1'];

if ($backend === 'sqlite') {
    $pdo = new PDO('sqlite:' . (string) getenv('KELID_RACE_SQLITE'));
} else {
    $pdo = TestConnections::pdo($backend);
}
if (!$pdo instanceof PDO) {
    fwrite(STDERR, "no connection\n");
    exit(2);
}
$store = new PdoStore($pdo, 'kelid_kv', null, null, 0);

// Start barrier: every worker is connected and spins until the same instant.
while (microtime(true) < (float) $startAt) {
}

$out = [];
$now = (int) floor((float) $startAt * 1000);
for ($i = 0; $i < (int) $repeat; ++$i) {
    $out[] = match ($mode) {
        'getdel' => $store->getDel($key),
        'nx' => $store->set($key, 'w' . getmypid(), 60, true),
        'hit' => $store->windowHit($key, $now, 60_000, 10)['allowed'],
        'incr' => $store->incr($key, 60),
        'distinct' => $store->distinctAdd($key, 'm' . getmypid() . '-' . $i, 60, 7),
        default => throw new RuntimeException('unknown mode'),
    };
}
echo json_encode($out, JSON_THROW_ON_ERROR);
