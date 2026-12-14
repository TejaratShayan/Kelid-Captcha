<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use JsonException;
use RuntimeException;

/** Loads tests/Fixtures/puzzle-vectors.json (made by tools/vectors-puzzles.mjs) once per run. */
final class PuzzleFixture
{
    /** @var array<string, mixed>|null */
    private static ?array $data = null;

    private function __construct() {}

    public static function path(string $relative = 'puzzle-vectors.json'): string
    {
        return __DIR__ . '/../Fixtures/' . $relative;
    }

    /**
     * @return array<string, mixed>
     */
    public static function all(): array
    {
        if (self::$data === null) {
            $json = file_get_contents(self::path());
            if ($json === false) {
                throw new RuntimeException('puzzle-vectors.json is missing (run tools/vectors-puzzles.mjs)');
            }
            try {
                /** @var array<string, mixed> $decoded */
                $decoded = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
            } catch (JsonException $e) {
                throw new RuntimeException('puzzle-vectors.json is not valid JSON', 0, $e);
            }
            self::$data = $decoded;
        }

        return self::$data;
    }

    /**
     * @return list<mixed>
     */
    public static function section(string $name): array
    {
        $section = self::all()[$name] ?? null;
        if (!is_array($section) || !array_is_list($section)) {
            throw new RuntimeException("fixture section $name missing");
        }

        return $section;
    }

    /**
     * Data provider rows keyed by a readable id.
     *
     * @return iterable<string, array{array<string, mixed>}>
     */
    public static function rows(string $name): iterable
    {
        foreach (self::section($name) as $vector) {
            /** @var array<string, mixed> $vector */
            /** @var array{type: string, seed: int, style: int, locale: string|null} $vector */
            $id = $vector['type'] . '-' . $vector['seed'] . '-s' . $vector['style'] . ($vector['locale'] !== null ? '-' . $vector['locale'] : '');
            yield $id => [$vector];
        }
    }

    /**
     * @return list<string>
     */
    public static function styleSecrets(): array
    {
        /** @var list<string> $secrets */
        $secrets = self::all()['styleSecrets'];

        return $secrets;
    }
}
