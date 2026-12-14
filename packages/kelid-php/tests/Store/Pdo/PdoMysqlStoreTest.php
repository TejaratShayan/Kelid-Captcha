<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Pdo;

use PDO;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;
use TejaratShayan\Kelid\Tests\Store\Support\TestConnections;

/** MySQL; skipped unless KELID_TEST_MYSQL_DSN is set. */
final class PdoMysqlStoreTest extends PdoStoreTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        if (TestConnections::pdoParams('MYSQL') === null) {
            self::markTestSkipped('Set KELID_TEST_MYSQL_DSN to run the MySQL store tests.');
        }
        PdoStore::migrate($this->connect());
    }

    protected function connect(): PDO
    {
        $pdo = TestConnections::pdo('MYSQL');
        \assert($pdo instanceof PDO);

        return $pdo;
    }
}
