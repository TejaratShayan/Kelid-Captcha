<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use Closure;
use InvalidArgumentException;
use TejaratShayan\Kelid\Random\RandomInterface;
use TejaratShayan\Kelid\Random\SecureRandom;

/**
 * Random source of one puzzle. Every layout decision (positions, colours, shapes, rotation,
 * decoys, the answer itself) is drawn from the CSPRNG, so nothing about a puzzle is predictable
 * from another one. The bytes come from a small pool to keep generation fast; {@see pixelNoise()}
 * derives a cheap per-pixel stream from a fresh CSPRNG seed (grain is texture only, never layout
 * or answer).
 *
 * The class is intentionally not final: tests subclass it with a seeded generator, the only place
 * where determinism is wanted.
 */
class Rng
{
    private const POOL_BYTES = 1024;
    private const TWO_32 = 4294967296.0;

    public readonly StyleProfile $style;
    private string $pool = '';
    private int $at = 0;
    private readonly RandomInterface $random;

    public function __construct(
        ?StyleProfile $style = null,
        public readonly ?CustomPainters $customPainters = null,
        ?RandomInterface $random = null,
    ) {
        $this->style = $style ?? Style::default();
        $this->random = $random ?? new SecureRandom();
    }

    /** Uniform float in [0, 1) with 32 bits of resolution. */
    public function float(): float
    {
        if ($this->pool === '' || $this->at + 4 > self::POOL_BYTES) {
            $this->pool = $this->random->bytes(self::POOL_BYTES);
            $this->at = 0;
        }
        /** @var array{1: int} $value */
        $value = unpack('N', $this->pool, $this->at);
        $this->at += 4;

        return $value[1] / self::TWO_32;
    }

    public function between(float|int $min, float|int $max): float
    {
        return $min + $this->float() * ($max - $min);
    }

    /** Integer in [min, max] (inclusive). */
    public function int(int $min, int $max): int
    {
        return $min + (int) floor($this->float() * ($max - $min + 1));
    }

    public function chance(float|int $probability): bool
    {
        return $this->float() < $probability;
    }

    /**
     * Picks by relative weight (weights are positive).
     *
     * @template T
     *
     * @param list<T>             $items
     * @param Closure(T): (float|int) $weight
     *
     * @return T
     */
    public function weighted(array $items, Closure $weight): mixed
    {
        $total = 0.0;
        foreach ($items as $item) {
            $total += $weight($item);
        }
        $at = $this->float() * $total;
        foreach ($items as $item) {
            $at -= $weight($item);
            if ($at < 0) {
                return $item;
            }
        }

        $last = array_slice($items, -1);
        if ($last === []) {
            throw new InvalidArgumentException('weighted pick from an empty list');
        }

        return $last[0];
    }

    /**
     * Uniform float in a range.
     *
     * @param array{float|int, float|int} $range
     */
    public function range(array $range): float
    {
        return $this->between($range[0], $range[1]);
    }

    /**
     * @template T
     *
     * @param list<T> $items
     *
     * @return T
     */
    public function pick(array $items): mixed
    {
        $index = (int) floor($this->float() * count($items));
        if (!array_key_exists($index, $items)) {
            throw new InvalidArgumentException('pick from an empty list');
        }
        /** @var T $item */
        $item = $items[$index];

        return $item;
    }

    /**
     * Fisher-Yates shuffle into a new list.
     *
     * @template T
     *
     * @param list<T> $items
     *
     * @return list<T>
     */
    public function shuffle(array $items): array
    {
        /** @var list<T> $copy */
        $copy = $items;
        for ($index = count($copy) - 1; $index > 0; --$index) {
            $other = $this->int(0, $index);
            [$copy[$index], $copy[$other]] = [$copy[$other], $copy[$index]];
        }

        return array_values($copy);
    }

    /**
     * A fast deterministic stream (xorshift32) seeded from the CSPRNG: texture grain only.
     *
     * @return Closure(): float
     */
    public function pixelNoise(): Closure
    {
        /** @var array{1: int} $seed */
        $seed = unpack('N', $this->random->bytes(4));
        $state = $seed[1] !== 0 ? $seed[1] : 0x9E3779B9;

        return static function () use (&$state): float {
            $state ^= ($state << 13) & 0xFFFFFFFF;
            $state ^= $state >> 17;
            $state ^= ($state << 5) & 0xFFFFFFFF;

            return $state / self::TWO_32;
        };
    }
}
