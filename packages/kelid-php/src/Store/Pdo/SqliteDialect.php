<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Pdo;

use PDO;
use PDOException;
use TejaratShayan\Kelid\Exception\StoreException;

/**
 * SQLite. Writers are serialised by the database lock: multi-statement units start with
 * `BEGIN IMMEDIATE` (no read-to-write upgrade, so no spurious SQLITE_BUSY deadlock) and a busy
 * timeout makes other writers wait. `DELETE ... RETURNING` needs SQLite 3.35; older versions use
 * the transaction path. For a file database enable WAL (`PRAGMA journal_mode=WAL`) for readers.
 */
final class SqliteDialect extends AbstractOnConflictDialect
{
    private ?bool $returning = null;

    public function name(): string
    {
        return 'sqlite';
    }

    public function configure(PDO $pdo, int $busyTimeoutMs): void
    {
        $pdo->exec('PRAGMA busy_timeout = ' . max(0, $busyTimeoutMs));
        $version = $pdo->query('SELECT sqlite_version()');
        $number = $version === false ? '' : (string) $version->fetchColumn();
        if ($number === '' || version_compare($number, '3.24.0', '<')) {
            throw new StoreException('PdoStore needs SQLite 3.24 or newer (3.35 for the single-statement paths).');
        }
        $this->returning = version_compare($number, '3.35.0', '>=');
    }

    public function begin(PDO $pdo): void
    {
        $pdo->exec('BEGIN IMMEDIATE');
    }

    public function isRetryable(PDOException $e): bool
    {
        $info = $e->errorInfo;
        $code = \is_array($info) && \is_int($info[1] ?? null) ? $info[1] & 0xFF : 0;

        // 5 SQLITE_BUSY, 6 SQLITE_LOCKED.
        return $code === 5 || $code === 6;
    }

    public function lockClause(): string
    {
        return '';
    }

    public function hasDeleteReturning(PDO $pdo): bool
    {
        return $this->returning ?? true;
    }
}
