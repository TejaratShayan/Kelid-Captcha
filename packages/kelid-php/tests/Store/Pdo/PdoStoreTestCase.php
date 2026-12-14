<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Pdo;

use Closure;
use InvalidArgumentException;
use PDO;
use PDOException;
use TejaratShayan\Kelid\Exception\StoreException;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;
use TejaratShayan\Kelid\Store\StoreInterface;
use TejaratShayan\Kelid\Tests\Store\StoreContractTestCase;

/** The contract plus the cases that only make sense for the SQL store. */
abstract class PdoStoreTestCase extends StoreContractTestCase
{
    /** A fresh PDO connection to the (already migrated) test database. */
    abstract protected function connect(): PDO;

    protected function makeStore(Closure $clock): StoreInterface
    {
        return new PdoStore($this->connect(), 'kelid_kv', null, $clock);
    }

    public function testMigrateIsIdempotentAndHonoursTheTableName(): void
    {
        $pdo = $this->connect();
        PdoStore::migrate($pdo);
        PdoStore::migrate($pdo);
        PdoStore::migrate($pdo, 'kelid_custom_kv');
        $store = new PdoStore($pdo, 'kelid_custom_kv', null, fn(): int => $this->clockMs);
        $key = $this->unique();
        self::assertTrue($store->set($key, 'v', 60));
        self::assertSame('v', $store->get($key));
        $pdo->exec('DROP TABLE kelid_custom_kv');
    }

    public function testPurgeExpiredRemovesOnlyExpiredRows(): void
    {
        $store = new PdoStore($this->connect(), 'kelid_kv', null, fn(): int => $this->clockMs, 0);
        $keep = $this->unique();
        $drop = $this->unique();
        $store->set($keep, 'v', 3600);
        $store->set($drop, 'v', 1);
        $store->incr($drop . 'c', 1);
        $store->windowAdd($drop . 'w', $this->clockMs, 1000, 10);
        $store->distinctAdd($drop . 's', 'm', 1, 10);
        $this->advance(5000);
        self::assertGreaterThanOrEqual(4, $store->purgeExpired());
        self::assertSame(0, $store->purgeExpired());
        self::assertSame('v', $store->get($keep));
    }

    public function testRandomPurgeNeverFailsAWrite(): void
    {
        $store = new PdoStore($this->connect(), 'kelid_kv', null, fn(): int => $this->clockMs, 1);
        for ($i = 0; $i < 5; ++$i) {
            self::assertTrue($store->set($this->unique(), 'v', 1));
            $this->advance(1500);
        }
    }

    public function testErrorsDoNotLeakKeysOrServerMessages(): void
    {
        $pdo = $this->connect();
        $store = new PdoStore($pdo, 'kelid_missing_table', null, fn(): int => $this->clockMs);
        try {
            $store->get('super-secret-key');
            self::fail('Expected a StoreException.');
        } catch (StoreException $e) {
            self::assertStringNotContainsString('super-secret-key', $e->getMessage());
            self::assertStringNotContainsString('kelid_missing_table', $e->getMessage());
            self::assertStringContainsString('SQLSTATE', $e->getMessage());
            self::assertNull($e->getPrevious());
        }
        $debug = new PdoStore($pdo, 'kelid_missing_table', null, fn(): int => $this->clockMs, 1000, true);
        try {
            $debug->get('k');
            self::fail('Expected a StoreException.');
        } catch (StoreException $e) {
            self::assertInstanceOf(PDOException::class, $e->getPrevious());
        }
    }

    public function testTheStoreForcesExceptionErrorMode(): void
    {
        $pdo = $this->connect();
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_SILENT);
        new PdoStore($pdo);
        self::assertSame(PDO::ERRMODE_EXCEPTION, $pdo->getAttribute(PDO::ATTR_ERRMODE));
    }

    public function testRejectsBadKeysAndTableNames(): void
    {
        $store = $this->store();
        $this->expectException(InvalidArgumentException::class);
        $store->get(str_repeat('k', 256));
    }

    public function testRejectsABadTableName(): void
    {
        $this->expectException(\TejaratShayan\Kelid\Exception\ConfigException::class);
        new PdoStore($this->connect(), 'bad name; DROP TABLE x');
    }

    public function testOpenTransactionIsRefusedNotCommitted(): void
    {
        $pdo = $this->connect();
        $store = new PdoStore($pdo, 'kelid_kv', null, fn(): int => $this->clockMs);
        $key = $this->unique();
        $pdo->beginTransaction();
        try {
            $this->expectException(StoreException::class);
            $store->windowAdd($key, $this->clockMs, 1000, 5);
        } finally {
            $pdo->rollBack();
        }
    }
}
