<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Pdo;

use PDO;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;

/** SQLite in memory: every connection is its own database, so one PDO is shared by all handles. */
final class PdoSqliteMemoryStoreTest extends PdoStoreTestCase
{
    private ?PDO $pdo = null;

    protected function setUp(): void
    {
        parent::setUp();
        if (!\extension_loaded('pdo_sqlite')) {
            self::markTestSkipped('pdo_sqlite is not available.');
        }
        $this->pdo = new PDO('sqlite::memory:');
        PdoStore::migrate($this->pdo);
    }

    protected function connect(): PDO
    {
        \assert($this->pdo instanceof PDO);

        return $this->pdo;
    }
}
