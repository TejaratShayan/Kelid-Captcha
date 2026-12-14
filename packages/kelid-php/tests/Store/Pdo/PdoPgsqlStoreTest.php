<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Pdo;

use PDO;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;
use TejaratShayan\Kelid\Tests\Store\Support\TestConnections;

/** PostgreSQL; skipped unless KELID_TEST_PGSQL_DSN is set. */
final class PdoPgsqlStoreTest extends PdoStoreTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        if (TestConnections::pdoParams('PGSQL') === null) {
            self::markTestSkipped('Set KELID_TEST_PGSQL_DSN to run the PostgreSQL store tests.');
        }
        PdoStore::migrate($this->connect());
    }

    protected function connect(): PDO
    {
        $pdo = TestConnections::pdo('PGSQL');
        \assert($pdo instanceof PDO);

        return $pdo;
    }
}
