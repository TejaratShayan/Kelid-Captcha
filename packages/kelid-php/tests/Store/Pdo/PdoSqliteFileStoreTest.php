<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Pdo;

use PDO;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;

/** SQLite file database: every handle is a separate connection, like separate workers. */
final class PdoSqliteFileStoreTest extends PdoStoreTestCase
{
    private string $file = '';

    protected function setUp(): void
    {
        parent::setUp();
        if (!\extension_loaded('pdo_sqlite')) {
            self::markTestSkipped('pdo_sqlite is not available.');
        }
        $this->file = sys_get_temp_dir() . '/kelid-store-' . bin2hex(random_bytes(6)) . '.sqlite';
        PdoStore::migrate($this->connect());
    }

    protected function tearDown(): void
    {
        foreach (['', '-wal', '-shm', '-journal'] as $suffix) {
            if (is_file($this->file . $suffix)) {
                unlink($this->file . $suffix);
            }
        }
    }

    protected function connect(): PDO
    {
        return new PDO('sqlite:' . $this->file);
    }
}
