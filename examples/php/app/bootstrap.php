<?php

declare(strict_types=1);

/**
 * Builds the Kelid services of the example. Returns them in an array so that the router stays
 * short. In a real application this is your dependency-injection container or service provider.
 */

use TejaratShayan\Kelid\Challenge\KelidEvent;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Clearance\Clearance;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Gate\ChallengeLimits;
use TejaratShayan\Kelid\Gate\Gate;
use TejaratShayan\Kelid\Http\HttpOptions;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\RateLimit\RateLimitRule;
use TejaratShayan\Kelid\Risk\Risk;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;

// Composer's autoloader when `composer install` ran here; inside the monorepo a plain PSR-4
// autoloader for the package source works without any install.
$autoload = __DIR__ . '/../vendor/autoload.php';
if (is_file($autoload)) {
    require $autoload;
} else {
    require __DIR__ . '/../../../packages/kelid-php/tools/dev-autoload.php';
}

$env = static fn (string $name): ?string => ($value = getenv($name)) === false || $value === '' ? null : $value;

// The secret signs challenges: it must be private and stable. The fake default exists only so that
// the demo starts with APP_ENV=dev; anything else refuses to start without a real secret.
$secret = $env('KELID_SECRET');
if ($secret === null) {
    if ($env('APP_ENV') !== 'dev') {
        throw new RuntimeException('Set KELID_SECRET (16+ random characters), or APP_ENV=dev for the demo secret.');
    }
    $secret = 'dev-only-NOT-A-SECRET-change-me-0123456789';
}

// One SQLite file shared by every request and worker (MemoryStore lives and dies with one PHP
// request under php -S and under PHP-FPM, so it can never hold a challenge until it is verified).
$dbPath = $env('KELID_DB') ?? __DIR__ . '/../var/kelid.sqlite';
$fresh = !is_file($dbPath);
$pdo = new PDO('sqlite:' . $dbPath);
if ($fresh) {
    $pdo->exec('PRAGMA journal_mode = WAL'); // readers do not block the writer (persistent in the file)
}
PdoStore::migrate($pdo); // idempotent: CREATE TABLE IF NOT EXISTS
$store = new PdoStore($pdo);

$e2e = $env('KELID_E2E') === '1';
// End-to-end only: the suite picks the puzzle type per test with a cookie (the server normally
// rotates through all types). Ignored unless KELID_E2E=1.
$e2eType = $e2e && is_string($_COOKIE['kelid-e2e-type'] ?? null) ? PuzzleType::tryFrom($_COOKIE['kelid-e2e-type']) : null;

$kelid = new Kelid(new KelidOptions(
    secret: $secret,
    store: $store,
    types: $e2eType === null ? null : [$e2eType],
    checkbox: true, // the opt-in "I'm not a robot" level
    // Metrics hook: the end-to-end suite logs the outcome of each verification here (KELID_E2E_LOG).
    onEvent: ($logFile = $env('KELID_E2E_LOG')) === null ? null : static function (KelidEvent $event) use ($logFile): void {
        file_put_contents($logFile, json_encode($event) . "\n", FILE_APPEND | LOCK_EX);
    },
));
$risk = new Risk($store);
$clearance = new Clearance($store, $risk, ttlSeconds: 1800, costlyBudget: 3);
$gate = new Gate(
    $kelid,
    $risk,
    $store,
    $clearance,
    // Issuing a puzzle is CPU work: bound it per address. The end-to-end test asks for many.
    challengeLimits: $e2e ? new ChallengeLimits(new RateLimitRule(1000, 60), new RateLimitRule(1000, 60), new RateLimitRule(1000, 60)) : null,
    onError: static fn (Throwable $error) => error_log('kelid store: ' . $error::class),
);

return [
    'kelid' => $kelid,
    'gate' => $gate,
    'store' => $store,
    'e2e' => $e2e,
    // X-Forwarded-For is ignored: this example has no proxy in front of it. Behind your own proxy
    // that overwrites the header, set trustProxy: true.
    'http' => new HttpOptions(
        trustProxy: false,
        actions: ['login', 'contact', 'comment', 'send-sms'],
        onError: static fn (Throwable $error) => error_log('kelid: ' . $error::class . ': ' . $error->getMessage()),
    ),
];
