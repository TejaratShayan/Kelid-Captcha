# Stores for Kelid PHP

Every piece of state Kelid keeps (pending challenges, one-time passes, failure counters, sliding
windows, clearances) lives in a **store**: an implementation of
`TejaratShayan\Kelid\Store\StoreInterface`. PHP-FPM and `mod_php` share no memory between requests, so
a challenge issued by one request can only be verified by another through a shared store.

| Store         | Shared by                                   | Use it for                                                                                  |
| ------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `MemoryStore` | one PHP process                             | Tests, the CLI, long-running workers (Swoole, RoadRunner, FrankenPHP worker mode, ReactPHP) |
| `PdoStore`    | every process that reaches the database     | PostgreSQL, MySQL/MariaDB or SQLite (SQLite: one host); no extra service to run             |
| `RedisStore`  | every process that reaches the Redis server | Several servers, high request rates; Redis, Valkey, KeyDB; phpredis or Predis               |

Never use `MemoryStore` under PHP-FPM, Apache `mod_php` or `php -S`: every request would see an empty
store, no challenge could ever be verified and all rate limits would reset on each request.

All stores give the same guarantees (they run the same contract tests): `getDel` is atomic (a
challenge is consumed exactly once even under parallel submissions), counters and windows never lose
an update, keys expire by TTL. Stores report failures as `TejaratShayan\Kelid\Exception\StoreException`
(no keys, values or credentials in the message); the gate then fails closed for solutions and degrades
towards stricter scoring.

## Redis and Valkey (`RedisStore`)

`RedisStore` talks raw commands through a small client interface, so it works with the phpredis
extension (`PhpRedisClient`) or Predis (`PredisClient`):

```php
use TejaratShayan\Kelid\Store\Redis\{PhpRedisClient, PredisClient, RedisStore};

$store = new RedisStore(new PhpRedisClient($redis), prefix: 'myapp:kelid:');
$store = new RedisStore(new PredisClient($predis), prefix: 'myapp:kelid:');
```

### Timeouts are not optional

PHP's default socket timeouts are long (`default_socket_timeout` is 60 s). Without your own, a Redis
that stops answering holds every PHP worker for a minute and the whole site goes down with it. Set a
connect timeout and a read timeout of about one second; Kelid then sees a `StoreException` quickly and
fails closed (503) instead of hanging.

**phpredis**

```php
$redis = new \Redis();
// host, port, connect timeout (s), persistent id, retry interval (ms), read timeout (s)
$redis->connect('redis.internal', 6379, 1.0, null, 0, 1.0);
$redis->setOption(\Redis::OPT_READ_TIMEOUT, 1.0);   // also applies to the commands after connect
// $redis->auth(['user', 'secret']);                  // when your server needs it
// $redis->select(2);                                 // a database of your own
```

Do not set `\Redis::OPT_PREFIX` or a serializer (`OPT_SERIALIZER`): `PhpRedisClient` refuses them
(`ConfigException`), because the store adds its own prefix and sends plain strings. Use `pconnect`
only if you know your FPM pool model well; a persistent connection that was left in a bad state
after a timeout is a classic source of hard-to-find errors. For a cluster use `\RedisCluster` with
the same timeouts in its constructor (`new \RedisCluster(null, $seeds, 1.0, 1.0)`).

**Predis**

```php
$predis = new \Predis\Client(
    ['scheme' => 'tcp', 'host' => 'redis.internal', 'port' => 6379,
     'timeout' => 1.0,              // connect timeout (s)
     'read_write_timeout' => 1.0],  // per read or write (s)
);
```

Do not use the Predis `prefix` option (the store adds its own).

### Cluster, sentinel and hash tags

Every store operation touches **exactly one key** (the Lua scripts take one key), so Redis Cluster
needs no hash tags and never raises `CROSSSLOT`. Do not add `{...}` tags to the prefix. Single use of a
challenge is `GETDEL` (Redis 6.2+ and Valkey); older servers fall back to a Lua script automatically.
With Sentinel, give Predis the sentinel connection parameters (or phpredis `RedisSentinel`) and keep
the same timeouts; after a failover a few requests may see a `StoreException` and be answered 503
while clients reconnect.

### Key prefix

The default prefix is `kelid:`. Give each application and each environment its own
(`myapp:staging:kelid:`) when they share a Redis server. The prefix is also how a PHP and a Node
deployment share state: both use the same key layout, so a challenge issued by one can be verified by
the other when they share the store, the `secret` and the prefix (the Node `redisStore` takes the
same `prefix` option).

### Memory and persistence

Keys carry a TTL (challenges two minutes by default, counters 15 minutes to 24 hours, device
memory 90 days). Run Redis with `maxmemory-policy volatile-lru` or `allkeys-lru` if it is shared with
a cache, and treat the data as disposable: losing it only means that challenges in flight fail
(`expired`) and counters start from zero.

## SQL databases (`PdoStore`)

`PdoStore` keeps everything in one table, `kelid_kv`, on a `\PDO` connection you already have.

```php
use TejaratShayan\Kelid\Store\Pdo\PdoStore;

PdoStore::migrate($pdo);        // CREATE TABLE IF NOT EXISTS: idempotent, safe on every deploy
$store = new PdoStore($pdo);    // table 'kelid_kv', dialect detected from the driver
```

`PdoStore::migrate($pdo, 'my_table')` creates a table of another name (the name is validated: a letter or
underscore, then letters, digits and underscores, at most 63 characters). The statements are in `migrations/pdo/{pgsql,mysql,sqlite}.sql`;
run those files with your migration tool instead if you prefer (Phinx, Doctrine Migrations, Laravel
migrations, Flyway); they are idempotent, and the table name must stay the one you pass to the
constructor.

Give the store **its own PDO connection**, not one with an open transaction, and keep the
connection options: the constructor sets `PDO::ERRMODE_EXCEPTION` (and native prepared statements for
PostgreSQL and MySQL). Set a connect and a query timeout on the connection (PostgreSQL
`connect_timeout`, `PDO::ATTR_TIMEOUT`, MySQL `PDO::ATTR_TIMEOUT` and `max_execution_time`) for the same
reason as with Redis.

### Atomicity

- `getDel` is `DELETE ... RETURNING` (PostgreSQL, SQLite 3.35+, MariaDB) or a transaction with
  `SELECT ... FOR UPDATE` then `DELETE` (MySQL).
- `set(..., nx: true)` and `incr` are single upserts that decide on the old row inside the statement.
- Windows and sets lock their one row (`FOR UPDATE`, or `BEGIN IMMEDIATE` on SQLite), so a limit is
  never exceeded. Deadlocks, serialization failures and lock timeouts are retried a few times with
  jittered back-off.
- Expiry timestamps come from the PHP clock: hosts that share a database should have clocks within
  a second of each other (use NTP).

### Purging expired rows

Expired rows are ignored when read, but they stay in the table until something deletes them. Do both:

```php
// A scheduler: cron, Laravel's schedule, Symfony Scheduler, a worker tick. Every minute is plenty.
$removed = $store->purgeExpired();
```

and leave the built-in opportunistic purge on (`purgeOneIn: 1000` by default: about one write in a
thousand also runs `purgeExpired()`), which keeps the table small even if the schedule stops. Set
`purgeOneIn: 0` only when your scheduler is reliable and you want no purge on the request path.

### PostgreSQL

PostgreSQL 9.5 or newer. Use the primary for the store: reads are as important as writes. The
table uses `VARCHAR(255)` keys with a primary key; there is nothing to tune except autovacuum:
the table is write-heavy with short-lived rows, so keep autovacuum on and, for a busy site, lower
`autovacuum_vacuum_scale_factor` on `kelid_kv` (for example 0.02). The store uses native prepared statements, so behind PgBouncer in transaction pooling mode use
version 1.21 or newer (protocol-level prepared statements), or session pooling, or connect directly.

### MySQL and MariaDB

MySQL 5.7+/8.x, MariaDB 10.x with InnoDB. Keys are `VARBINARY(255)` so comparisons are exact and
case sensitive whatever the database collation. `getDel` needs `SELECT ... FOR UPDATE`, so the
connection must be able to lock rows (InnoDB); a deadlock or lock wait timeout is retried a few
times and then surfaces as a `StoreException`. Do not point `PdoStore` at a read replica.

### SQLite

SQLite 3.24 or newer (3.35+ for the single-statement paths; the library checks). It is a good
choice for one host: a single small server, a staging site, the example in `examples/php`. It is not
for several hosts (a network file system does not give SQLite working locks).

```php
$fresh = !is_file($path);
$pdo = new \PDO('sqlite:' . $path);
if ($fresh) {
    $pdo->exec('PRAGMA journal_mode = WAL');   // persistent: set it once, readers never block the writer
}
PdoStore::migrate($pdo);
$store = new PdoStore($pdo, busyTimeoutMs: 5000);
```

- **WAL** lets readers work while a writer writes. It needs the database on a local disk (not NFS and,
  with Docker, not a bind mount from the host: put the file on a volume or in the container).
- Writers are serialised by the file lock: every multi-statement unit starts `BEGIN IMMEDIATE`, and
  `busyTimeoutMs` (default 5000) is how long another writer waits instead of failing with `SQLITE_BUSY`.
- Put the file in a directory that only the PHP user can read and write, outside the web root.

## MemoryStore

```php
$store = new \TejaratShayan\Kelid\Store\MemoryStore(maxKeys: 100_000);
```

Bounded by `maxKeys` (the oldest inserted keys are evicted first), expiry is lazy plus a periodic
sweep, and `purgeExpired()` exists for a long-running process that wants to sweep on its own
schedule. It is atomic inside one process because no method yields. Do not share one instance between
threads.

## Choosing

- One small server, no Redis: **SQLite** (WAL) or the PostgreSQL/MySQL you already run.
- Several servers behind a balancer: **Redis/Valkey** (fastest, TTLs are native) or the shared
  PostgreSQL/MySQL (nothing new to operate, but every captcha request adds a few queries).
- Long-running PHP workers that never restart between requests and run as one process: `MemoryStore`.

Whatever you choose, write your own store by implementing `StoreInterface` and run
`tests/Store/` (the contract tests) against it.
