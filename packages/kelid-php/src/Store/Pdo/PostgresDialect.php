<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Pdo;

use PDO;
use PDOException;

/** PostgreSQL 9.5+ (`ON CONFLICT`, `DELETE ... RETURNING`, row locks with `FOR UPDATE`). */
final class PostgresDialect extends AbstractOnConflictDialect
{
    public function name(): string
    {
        return 'pgsql';
    }

    public function configure(PDO $pdo, int $busyTimeoutMs): void
    {
        $pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, false);
    }

    public function begin(PDO $pdo): void
    {
        $pdo->exec('BEGIN');
    }

    public function isRetryable(PDOException $e): bool
    {
        // 40001 serialization_failure, 40P01 deadlock_detected, 55P03 lock_not_available.
        return \in_array((string) $e->getCode(), ['40001', '40P01', '55P03'], true);
    }

    public function lockClause(): string
    {
        return ' FOR UPDATE';
    }

    public function hasDeleteReturning(PDO $pdo): bool
    {
        return true;
    }
}
