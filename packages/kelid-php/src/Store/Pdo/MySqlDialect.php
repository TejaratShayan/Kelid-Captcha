<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Pdo;

use PDO;
use PDOException;

/**
 * MySQL 5.7+/8.x and MariaDB. MySQL has no `DELETE ... RETURNING`, so the atomic get-and-delete is
 * a transaction with `SELECT ... FOR UPDATE` then `DELETE`; MariaDB (which has it) uses the single
 * statement. `ON DUPLICATE KEY UPDATE` assignments are evaluated left to right and see earlier
 * assignments, so every expression that reads `expires_at` is written before `expires_at` itself.
 */
final class MySqlDialect implements PdoDialect
{
    private ?bool $mariaDb = null;

    public function name(): string
    {
        return 'mysql';
    }

    public function configure(PDO $pdo, int $busyTimeoutMs): void
    {
        $pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, false);
    }

    public function begin(PDO $pdo): void
    {
        $pdo->exec('START TRANSACTION');
    }

    public function isRetryable(PDOException $e): bool
    {
        $info = $e->errorInfo;
        $driverCode = \is_array($info) && \is_int($info[1] ?? null) ? $info[1] : 0;

        // 1213 deadlock, 1205 lock wait timeout; SQLSTATE 40001 is the deadlock state.
        return $driverCode === 1213 || $driverCode === 1205 || (string) $e->getCode() === '40001';
    }

    public function lockClause(): string
    {
        return ' FOR UPDATE';
    }

    public function hasDeleteReturning(PDO $pdo): bool
    {
        if ($this->mariaDb === null) {
            $statement = $pdo->query('SELECT VERSION()');
            $version = $statement === false ? '' : (string) $statement->fetchColumn();
            $this->mariaDb = stripos($version, 'mariadb') !== false;
        }

        return $this->mariaDb;
    }

    public function hasUpsertReturning(PDO $pdo): bool
    {
        return false;
    }

    public function upsertValue(string $table, string $key, string $value, int $expiresAt): array
    {
        return [
            "INSERT INTO {$table} (k, v, kind, expires_at) VALUES (?, ?, 0, ?) "
            . 'ON DUPLICATE KEY UPDATE v = ?, kind = 0, expires_at = ?',
            [$key, $value, $expiresAt, $value, $expiresAt],
        ];
    }

    public function insertValueIfFree(string $table, string $key, string $value, int $expiresAt, int $now): array
    {
        return [
            "INSERT INTO {$table} (k, v, kind, expires_at) VALUES (?, ?, 0, ?) "
            . 'ON DUPLICATE KEY UPDATE v = IF(expires_at <= ?, ?, v), kind = IF(expires_at <= ?, 0, kind), '
            . 'expires_at = IF(expires_at <= ?, ?, expires_at)',
            [$key, $value, $expiresAt, $now, $value, $now, $now, $expiresAt],
        ];
    }

    public function incrementCounter(PDO $pdo, string $table, string $key, int $expiresAt, int $now): array
    {
        $restart = '(expires_at <= ? OR kind <> 0)';

        return [
            "INSERT INTO {$table} (k, v, kind, expires_at) VALUES (?, '1', 0, ?) "
            . "ON DUPLICATE KEY UPDATE v = IF({$restart}, '1', CAST(CAST(v AS SIGNED) + 1 AS CHAR)), "
            . "expires_at = IF({$restart}, ?, expires_at), kind = 0",
            [$key, $expiresAt, $now, $now, $expiresAt],
        ];
    }

    public function ensureRow(string $table, string $key, int $kind, int $expiresAt): array
    {
        return [
            "INSERT INTO {$table} (k, v, kind, expires_at) VALUES (?, '', ?, ?) ON DUPLICATE KEY UPDATE k = k",
            [$key, $kind, $expiresAt],
        ];
    }
}
