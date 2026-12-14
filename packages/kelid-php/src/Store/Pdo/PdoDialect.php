<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Pdo;

use PDO;
use PDOException;

/**
 * SQL strategy of one database family for {@see PdoStore}. Statements are returned as
 * `[sql, positional parameters]`; the table name is already validated by the store.
 */
interface PdoDialect
{
    /** `pgsql`, `mysql` or `sqlite`; also the name of the file in `migrations/pdo/`. */
    public function name(): string;

    /** One-time connection setup (for example the SQLite busy timeout). May check the server version. */
    public function configure(PDO $pdo, int $busyTimeoutMs): void;

    /** Starts a transaction that takes its locks early enough to avoid upgrade deadlocks. */
    public function begin(PDO $pdo): void;

    /** Whether the error is a deadlock, serialization failure or lock timeout worth retrying. */
    public function isRetryable(PDOException $e): bool;

    /** Suffix for a `SELECT` that locks the row until the transaction ends (empty if the DB locks wider). */
    public function lockClause(): string;

    /** Whether `DELETE ... RETURNING` is available (single statement atomic get-and-delete). */
    public function hasDeleteReturning(PDO $pdo): bool;

    /** Whether the counter upsert can return the new value in the same statement. */
    public function hasUpsertReturning(PDO $pdo): bool;

    /**
     * Unconditional write of a plain value (overwrites any kind).
     *
     * @return array{string, list<int|string>}
     */
    public function upsertValue(string $table, string $key, string $value, int $expiresAt): array;

    /**
     * Writes a plain value only when the key is absent or expired. Affected rows are 1 when it was
     * written and 0 when a live key blocked it; the decision and the write are one statement.
     *
     * @return array{string, list<int|string>}
     */
    public function insertValueIfFree(string $table, string $key, string $value, int $expiresAt, int $now): array;

    /**
     * Increments a counter, creating it (or restarting an expired / foreign-kind row) at 1 with
     * `$expiresAt`. Returns the new value when {@see hasUpsertReturning()}.
     *
     * @return array{string, list<int|string>}
     */
    public function incrementCounter(PDO $pdo, string $table, string $key, int $expiresAt, int $now): array;

    /**
     * Creates the row of a window or distinct set if it does not exist (never touches an existing
     * row), so a following locking `SELECT` always has a row to lock.
     *
     * @return array{string, list<int|string>}
     */
    public function ensureRow(string $table, string $key, int $kind, int $expiresAt): array;
}
