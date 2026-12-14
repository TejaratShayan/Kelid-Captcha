<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Pdo;

use PDO;

/**
 * Shared SQL of the databases that speak `INSERT ... ON CONFLICT` and `RETURNING` (PostgreSQL and
 * SQLite). Both evaluate every `SET` expression against the old row, which the counter relies on.
 */
abstract class AbstractOnConflictDialect implements PdoDialect
{
    public function hasUpsertReturning(PDO $pdo): bool
    {
        return $this->hasDeleteReturning($pdo);
    }

    public function upsertValue(string $table, string $key, string $value, int $expiresAt): array
    {
        return [
            "INSERT INTO {$table} (k, v, kind, expires_at) VALUES (?, ?, 0, ?) "
            . 'ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, kind = 0, expires_at = EXCLUDED.expires_at',
            [$key, $value, $expiresAt],
        ];
    }

    public function insertValueIfFree(string $table, string $key, string $value, int $expiresAt, int $now): array
    {
        return [
            "INSERT INTO {$table} (k, v, kind, expires_at) VALUES (?, ?, 0, ?) "
            . 'ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, kind = 0, expires_at = EXCLUDED.expires_at '
            . "WHERE {$table}.expires_at <= ?",
            [$key, $value, $expiresAt, $now],
        ];
    }

    public function incrementCounter(PDO $pdo, string $table, string $key, int $expiresAt, int $now): array
    {
        $restart = "({$table}.expires_at <= ? OR {$table}.kind <> 0)";
        $sql = "INSERT INTO {$table} (k, v, kind, expires_at) VALUES (?, '1', 0, ?) "
            . 'ON CONFLICT (k) DO UPDATE SET '
            . "v = CASE WHEN {$restart} THEN '1' ELSE CAST(CAST({$table}.v AS BIGINT) + 1 AS TEXT) END, "
            . "expires_at = CASE WHEN {$restart} THEN EXCLUDED.expires_at ELSE {$table}.expires_at END, "
            . 'kind = 0';
        if ($this->hasUpsertReturning($pdo)) {
            $sql .= ' RETURNING v';
        }

        return [$sql, [$key, $expiresAt, $now, $now]];
    }

    public function ensureRow(string $table, string $key, int $kind, int $expiresAt): array
    {
        return [
            "INSERT INTO {$table} (k, v, kind, expires_at) VALUES (?, '', ?, ?) ON CONFLICT (k) DO NOTHING",
            [$key, $kind, $expiresAt],
        ];
    }
}
