<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Store\Pdo;

use Closure;
use InvalidArgumentException;
use PDO;
use PDOException;
use PDOStatement;
use stdClass;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Exception\StoreException;
use TejaratShayan\Kelid\Store\StoreInterface;
use Throwable;

/**
 * Store on a SQL database through PDO: PostgreSQL 9.5+, MySQL 5.7+/8.x, MariaDB 10.x or SQLite
 * 3.24+ (3.35+ recommended). Shared by any number of PHP workers and hosts (SQLite: one host).
 *
 * Schema: one table (default `kelid_kv`, see `migrations/pdo/*.sql` and {@see self::migrate()})
 * with `k` (key), `v` (value), `kind` (0 value/counter, 2 window, 3 distinct set) and
 * `expires_at` (absolute unix milliseconds of the store clock). A window keeps its event times as
 * a sorted comma separated list in `v`; a distinct set keeps the sha256 digests of its members.
 * Windows and sets are therefore one row per key, and that row is the lock.
 *
 * Atomicity: `getDel` is `DELETE ... RETURNING` (PostgreSQL, SQLite 3.35+, MariaDB) or a
 * transaction with `SELECT ... FOR UPDATE` then `DELETE` (MySQL); `set` with `$nx` and `incr` are
 * single upserts that decide on the old row inside the statement (expired rows are taken over
 * without a race); `windowHit`, `windowAdd` and `distinctAdd` lock the key row (`FOR UPDATE`, or
 * `BEGIN IMMEDIATE` on SQLite) so the limit can never be exceeded. Deadlocks, serialization
 * failures and lock timeouts are retried a few times with jittered backoff.
 *
 * Expiry is lazy on read and removed in bulk by {@see self::purgeExpired()} (call it from a
 * scheduler) plus an optional random purge after writes (`$purgeOneIn`). The expiry timestamps
 * come from the PHP clock, so hosts sharing one database need reasonably synchronised clocks.
 *
 * The constructor sets `PDO::ERRMODE_EXCEPTION` (and, for PostgreSQL and MySQL, native prepared
 * statements). Give the store its own connection, not one with an open transaction. Errors are
 * reported as {@see StoreException} carrying only the operation and SQLSTATE: server messages can
 * contain keys or values, so the original exception is attached only with `$debug`.
 */
final class PdoStore implements StoreInterface
{
    private const KIND_VALUE = 0;
    private const KIND_WINDOW = 2;
    private const KIND_SET = 3;

    private const ATTEMPTS = 5;
    private const MAX_KEY_BYTES = 255;

    private readonly PdoDialect $dialect;

    /** Marker a unit returns when it lost its row and must be retried (never equal to a real result). */
    private readonly object $retry;

    /** @var Closure(): int */
    private readonly Closure $clock;

    /**
     * @param (Closure(): int)|null $clock current time in milliseconds (tests); defaults to the wall clock
     * @param int $purgeOneIn run {@see self::purgeExpired()} after roughly one in this many writes (0 disables)
     * @param bool $debug attach the original PDOException to {@see StoreException} (may expose keys)
     */
    public function __construct(
        private readonly PDO $pdo,
        private readonly string $table = 'kelid_kv',
        ?PdoDialect $dialect = null,
        ?Closure $clock = null,
        private readonly int $purgeOneIn = 1000,
        private readonly bool $debug = false,
        int $busyTimeoutMs = 5000,
    ) {
        self::assertTable($table);
        $this->retry = new stdClass();
        $this->dialect = $dialect ?? self::dialectFor($pdo);
        $this->clock = $clock ?? static fn(): int => (int) floor(microtime(true) * 1000);
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        try {
            $this->dialect->configure($pdo, $busyTimeoutMs);
        } catch (PDOException $e) {
            throw $this->wrap('configure', $e);
        }
    }

    /** Creates the table and index if missing (idempotent). Returns nothing; throws {@see StoreException}. */
    public static function migrate(PDO $pdo, string $table = 'kelid_kv', ?PdoDialect $dialect = null): void
    {
        self::assertTable($table);
        $dialect ??= self::dialectFor($pdo);
        $file = \dirname(__DIR__, 3) . '/migrations/pdo/' . $dialect->name() . '.sql';
        $sql = file_get_contents($file);
        if ($sql === false) {
            throw new ConfigException('Cannot read the PdoStore migration ' . $dialect->name() . '.sql.');
        }
        $lines = array_filter(
            explode("\n", $sql),
            static fn(string $line): bool => !str_starts_with(ltrim($line), '--'),
        );
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        foreach (explode(';', str_replace('kelid_kv', $table, implode("\n", $lines))) as $statement) {
            if (trim($statement) === '') {
                continue;
            }
            try {
                $pdo->exec($statement);
            } catch (PDOException $e) {
                throw new StoreException(\sprintf('PdoStore migration failed (SQLSTATE %s).', (string) $e->getCode()));
            }
        }
    }

    public function set(string $key, string $value, int $ttlSeconds, bool $nx = false): bool
    {
        $this->assertKey($key);
        $now = $this->now();
        $expiresAt = $now + max(1, $ttlSeconds) * 1000;
        [$sql, $params] = $nx
            ? $this->dialect->insertValueIfFree($this->table, $key, $value, $expiresAt, $now)
            : $this->dialect->upsertValue($this->table, $key, $value, $expiresAt);
        $stored = $this->guard('set', fn(): bool => $this->execute($sql, $params)->rowCount() > 0);
        $this->maybePurge();

        return $stored;
    }

    public function get(string $key): ?string
    {
        $this->assertKey($key);
        $value = $this->guard('get', fn(): mixed => $this->execute(
            "SELECT v FROM {$this->table} WHERE k = ? AND kind = ? AND expires_at > ?",
            [$key, self::KIND_VALUE, $this->now()],
        )->fetchColumn());

        return \is_string($value) ? $value : (\is_int($value) ? (string) $value : null);
    }

    public function getDel(string $key): ?string
    {
        $this->assertKey($key);

        return $this->guard('getDel', function () use ($key): ?string {
            if ($this->dialect->hasDeleteReturning($this->pdo)) {
                $rows = $this->execute(
                    "DELETE FROM {$this->table} WHERE k = ? RETURNING v, kind, expires_at",
                    [$key],
                )->fetchAll(PDO::FETCH_NUM);
                $row = $rows[0] ?? null;
            } else {
                $row = $this->transaction(function () use ($key): ?array {
                    $found = $this->execute(
                        "SELECT v, kind, expires_at FROM {$this->table} WHERE k = ?" . $this->dialect->lockClause(),
                        [$key],
                    )->fetch(PDO::FETCH_NUM);
                    if (\is_array($found)) {
                        $this->execute("DELETE FROM {$this->table} WHERE k = ?", [$key]);
                    }

                    return \is_array($found) ? $found : null;
                });
            }
            if (!\is_array($row) || self::asInt($row[1]) !== self::KIND_VALUE || self::asInt($row[2]) <= $this->now()) {
                return null;
            }

            return self::asString($row[0]);
        });
    }

    public function del(string ...$keys): int
    {
        $removed = 0;
        foreach ($keys as $key) {
            $this->assertKey($key);
            $now = $this->now();
            $live = $this->guard('del', function () use ($key, $now): int {
                $count = (int) $this->execute(
                    "SELECT COUNT(*) FROM {$this->table} WHERE k = ? AND expires_at > ?",
                    [$key, $now],
                )->fetchColumn();
                $this->execute("DELETE FROM {$this->table} WHERE k = ?", [$key]);

                return $count;
            });
            $removed += $live;
        }

        return $removed;
    }

    public function incr(string $key, int $ttlSeconds): int
    {
        $this->assertKey($key);
        $now = $this->now();
        [$sql, $params] = $this->dialect->incrementCounter(
            $this->pdo,
            $this->table,
            $key,
            $now + max(1, $ttlSeconds) * 1000,
            $now,
        );
        $value = $this->guard('incr', function () use ($sql, $params, $key): int {
            if ($this->dialect->hasUpsertReturning($this->pdo)) {
                return (int) $this->execute($sql, $params)->fetchColumn();
            }

            // No RETURNING: the upsert keeps the row lock until commit, so the read sees our value.
            return $this->transaction(function () use ($sql, $params, $key): int {
                $this->execute($sql, $params);

                return (int) $this->execute("SELECT v FROM {$this->table} WHERE k = ?", [$key])->fetchColumn();
            });
        });
        $this->maybePurge();

        return $value;
    }

    public function windowHit(string $key, int $nowMs, int $windowMs, int $limit): array
    {
        $this->assertKey($key);
        $result = $this->lockedUpdate('windowHit', $key, self::KIND_WINDOW, $nowMs + $windowMs, function (string $raw, bool $present) use ($nowMs, $windowMs, $limit): array {
            $events = $present ? self::parseEvents($raw) : [];
            $events = array_values(array_filter($events, static fn(int $at): bool => $at > $nowMs - $windowMs));
            if (\count($events) >= $limit) {
                $oldest = $events[0] ?? $nowMs;

                return [null, null, [
                    'allowed' => false,
                    'count' => \count($events),
                    'retryAfterMs' => max(1, $oldest + $windowMs - $nowMs),
                ]];
            }
            $events[] = $nowMs;
            sort($events);

            return [implode(',', $events), $nowMs + $windowMs, [
                'allowed' => true,
                'count' => \count($events),
                'retryAfterMs' => 0,
            ]];
        });
        $this->maybePurge();

        /** @var array{allowed: bool, count: int, retryAfterMs: int} $result */
        return $result;
    }

    public function windowAdd(string $key, int $nowMs, int $retainMs, int $maxEntries): void
    {
        $this->assertKey($key);
        $this->lockedUpdate('windowAdd', $key, self::KIND_WINDOW, $nowMs + $retainMs, function (string $raw, bool $present) use ($nowMs, $retainMs, $maxEntries): array {
            $events = $present ? self::parseEvents($raw) : [];
            $events[] = $nowMs;
            sort($events);
            $events = array_values(array_filter($events, static fn(int $at): bool => $at > $nowMs - $retainMs));
            $events = \array_slice($events, -max(1, $maxEntries));

            return [implode(',', $events), $nowMs + $retainMs, true];
        });
        $this->maybePurge();
    }

    public function windowCount(string $key, int $sinceMs): int
    {
        $this->assertKey($key);
        $raw = $this->guard('windowCount', fn(): mixed => $this->execute(
            "SELECT v FROM {$this->table} WHERE k = ? AND kind = ? AND expires_at > ?",
            [$key, self::KIND_WINDOW, $this->now()],
        )->fetchColumn());

        return \is_string($raw)
            ? \count(array_filter(self::parseEvents($raw), static fn(int $at): bool => $at >= $sinceMs))
            : 0;
    }

    public function distinctAdd(string $key, string $member, int $ttlSeconds, int $cap): int
    {
        $this->assertKey($key);
        $digest = hash('sha256', $member);
        $count = $this->lockedUpdate('distinctAdd', $key, self::KIND_SET, $this->now() + max(1, $ttlSeconds) * 1000, function (string $raw, bool $present) use ($digest, $ttlSeconds, $cap): array {
            $members = $present ? self::parseMembers($raw) : [];
            if (isset($members[$digest]) || \count($members) < $cap) {
                $members[$digest] = true;
            }

            return [implode(',', array_keys($members)), $this->now() + max(1, $ttlSeconds) * 1000, \count($members)];
        });
        $this->maybePurge();

        return \is_int($count) ? $count : 0;
    }

    public function distinctCount(string $key): int
    {
        return \count($this->members($key));
    }

    public function distinctHas(string $key, string $member): bool
    {
        return isset($this->members($key)[hash('sha256', $member)]);
    }

    /** Deletes every expired row; returns how many. Call it from a scheduler (cron, worker tick). */
    public function purgeExpired(): int
    {
        return $this->guard('purgeExpired', fn(): int => $this->execute(
            "DELETE FROM {$this->table} WHERE expires_at <= ?",
            [$this->now()],
        )->rowCount());
    }

    /**
     * Locks (creating if needed) the row of a window or set, lets `$compute` produce the new
     * content, and writes it in one transaction. `$compute(raw, present)` returns
     * `[newValue|null, newExpiry|null, result]`; a null value means "nothing to write".
     *
     * @param Closure(string, bool): array{string|null, int|null, mixed} $compute
     */
    private function lockedUpdate(string $operation, string $key, int $kind, int $initialExpiry, Closure $compute): mixed
    {
        [$ensureSql, $ensureParams] = $this->dialect->ensureRow($this->table, $key, $kind, $initialExpiry);

        return $this->guard($operation, function () use ($key, $kind, $ensureSql, $ensureParams, $compute): mixed {
            // Autocommit insert-if-absent first: the locking SELECT below then always finds a row.
            $this->execute($ensureSql, $ensureParams);

            return $this->transaction(function () use ($key, $kind, $compute): mixed {
                $row = $this->execute(
                    "SELECT v, kind, expires_at FROM {$this->table} WHERE k = ?" . $this->dialect->lockClause(),
                    [$key],
                )->fetch(PDO::FETCH_NUM);
                if (!\is_array($row)) {
                    // Deleted between the insert and the lock: retry the whole unit.
                    return $this->retry;
                }
                $present = self::asInt($row[1]) === $kind && self::asInt($row[2]) > $this->now();
                [$value, $expiresAt, $result] = $compute($present ? self::asString($row[0]) : '', $present);
                if ($value !== null && $expiresAt !== null) {
                    $this->execute(
                        "UPDATE {$this->table} SET v = ?, kind = ?, expires_at = ? WHERE k = ?",
                        [$value, $kind, $expiresAt, $key],
                    );
                }

                return $result;
            });
        });
    }


    /**
     * @return array<string, true>
     */
    private function members(string $key): array
    {
        $this->assertKey($key);
        $raw = $this->guard('distinct', fn(): mixed => $this->execute(
            "SELECT v FROM {$this->table} WHERE k = ? AND kind = ? AND expires_at > ?",
            [$key, self::KIND_SET, $this->now()],
        )->fetchColumn());

        return \is_string($raw) ? self::parseMembers($raw) : [];
    }

    /** @return list<int> */
    private static function parseEvents(string $raw): array
    {
        return $raw === '' ? [] : array_map('intval', explode(',', $raw));
    }

    /** @return array<string, true> */
    private static function parseMembers(string $raw): array
    {
        return $raw === '' ? [] : array_fill_keys(explode(',', $raw), true);
    }

    /**
     * Runs `$unit` inside a transaction; a returned retry marker is handled by {@see guard()}.
     *
     * @template T
     * @param Closure(): T $unit
     * @return T
     */
    private function transaction(Closure $unit): mixed
    {
        if ($this->pdo->inTransaction()) {
            throw new StoreException('PdoStore needs a connection without an open transaction.');
        }
        $this->dialect->begin($this->pdo);
        try {
            $result = $unit();
            $this->pdo->exec('COMMIT');

            return $result;
        } catch (Throwable $e) {
            $this->rollback();

            throw $e;
        }
    }

    private function rollback(): void
    {
        try {
            $this->pdo->exec('ROLLBACK');
        } catch (Throwable) {
            // The connection is already broken or the transaction already ended; nothing to undo.
        }
    }

    /**
     * Runs one operation with bounded retries on deadlock, serialization failure, lock timeout and
     * vanished lock rows; converts failures to {@see StoreException} without server messages.
     *
     * @template T
     * @param Closure(): T $unit
     * @return T
     */
    private function guard(string $operation, Closure $unit): mixed
    {
        for ($attempt = 1; ; ++$attempt) {
            try {
                $result = $unit();
                if ($result !== $this->retry) {
                    return $result;
                }
                if ($attempt >= self::ATTEMPTS) {
                    throw new StoreException(\sprintf('PdoStore %s kept losing its row lock.', $operation));
                }
            } catch (PDOException $e) {
                if ($attempt >= self::ATTEMPTS || !$this->dialect->isRetryable($e)) {
                    throw $this->wrap($operation, $e);
                }
            }
            // Exponential backoff with full jitter: 1 ms .. 4 ms .. 16 ms ..
            usleep(random_int(0, 1000 * (4 ** ($attempt - 1))));
        }
    }

    private function wrap(string $operation, PDOException $e): StoreException
    {
        return new StoreException(
            \sprintf('PdoStore %s failed (SQLSTATE %s).', $operation, (string) $e->getCode()),
            $this->debug ? $e : null,
        );
    }

    /**
     * @param list<int|string> $params
     */
    private function execute(string $sql, array $params): PDOStatement
    {
        $statement = $this->pdo->prepare($sql);
        foreach ($params as $index => $param) {
            $statement->bindValue($index + 1, $param, \is_int($param) ? PDO::PARAM_INT : PDO::PARAM_STR);
        }
        $statement->execute();

        return $statement;
    }

    private function maybePurge(): void
    {
        if ($this->purgeOneIn > 0 && random_int(1, $this->purgeOneIn) === 1) {
            try {
                $this->purgeExpired();
            } catch (StoreException) {
                // Housekeeping must never fail the request that happened to trigger it.
            }
        }
    }

    private function now(): int
    {
        return ($this->clock)();
    }

    private function assertKey(string $key): void
    {
        if ($key === '' || \strlen($key) > self::MAX_KEY_BYTES) {
            throw new InvalidArgumentException('A store key must be 1 to ' . self::MAX_KEY_BYTES . ' bytes long.');
        }
    }

    private static function asInt(mixed $value): int
    {
        return \is_int($value) || \is_string($value) || \is_float($value) ? (int) $value : 0;
    }

    private static function asString(mixed $value): string
    {
        return \is_string($value) || \is_int($value) ? (string) $value : '';
    }

    private static function assertTable(string $table): void
    {
        if (preg_match('/^[A-Za-z_][A-Za-z0-9_]{0,62}$/', $table) !== 1) {
            throw new ConfigException('Invalid PdoStore table name.');
        }
    }

    private static function dialectFor(PDO $pdo): PdoDialect
    {
        $driver = self::asString($pdo->getAttribute(PDO::ATTR_DRIVER_NAME));

        return match ($driver) {
            'pgsql' => new PostgresDialect(),
            'mysql' => new MySqlDialect(),
            'sqlite' => new SqliteDialect(),
            default => throw new ConfigException(\sprintf('PdoStore does not support the "%s" PDO driver.', $driver)),
        };
    }
}
