<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Store\Support;

use PDO;

/**
 * Connections for the integration tests, read from the environment:
 * `KELID_TEST_PGSQL_DSN`, `KELID_TEST_MYSQL_DSN` (each with optional `_USER` / `_PASSWORD`) and
 * `KELID_TEST_REDIS_URL` (`redis://host:port[/db]`). A missing variable means "skip".
 */
final class TestConnections
{
    /** @return array{string, ?string, ?string}|null dsn, user, password */
    public static function pdoParams(string $backend): ?array
    {
        $name = 'KELID_TEST_' . strtoupper($backend);
        $dsn = getenv($name . '_DSN');
        if (!\is_string($dsn) || $dsn === '') {
            return null;
        }
        $user = getenv($name . '_USER');
        $password = getenv($name . '_PASSWORD');

        return [$dsn, \is_string($user) && $user !== '' ? $user : null, \is_string($password) ? $password : null];
    }

    public static function pdo(string $backend): ?PDO
    {
        $params = self::pdoParams($backend);
        if ($params === null) {
            return null;
        }

        return new PDO($params[0], $params[1], $params[2], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    }

    /** @return array{host: string, port: int, db: int}|null */
    public static function redis(): ?array
    {
        $url = getenv('KELID_TEST_REDIS_URL');
        if (!\is_string($url) || $url === '') {
            return null;
        }
        $parts = parse_url($url);
        if ($parts === false || !isset($parts['host'])) {
            return null;
        }
        $db = isset($parts['path']) && ctype_digit(ltrim($parts['path'], '/')) && $parts['path'] !== '/'
            ? (int) ltrim($parts['path'], '/')
            : 0;

        return ['host' => $parts['host'], 'port' => $parts['port'] ?? 6379, 'db' => $db];
    }
}
