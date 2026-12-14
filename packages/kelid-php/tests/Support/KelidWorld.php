<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Tests\Support;

use Closure;
use TejaratShayan\Kelid\Challenge\KelidEvent;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Store\MemoryStore;
use TejaratShayan\Kelid\Store\StoreInterface;

/**
 * A Kelid on a controllable clock with an in-memory store, the known-puzzle seam and a
 * deterministic random source; collects the observer events.
 */
final class KelidWorld
{
    public const SECRET = 'test-secret-of-sufficient-length-000';
    public const START = 1_700_000_000_000;

    public int $now = self::START;

    public readonly StoreInterface $store;
    public readonly Kelid $kelid;
    public readonly KnownPuzzles $solver;

    /** @var list<KelidEvent> */
    public array $events = [];

    /**
     * @param array<string, mixed> $options named {@see KelidOptions} arguments overriding the defaults
     */
    public function __construct(array $options = [], ?StoreInterface $store = null, string $randomSeed = 'world')
    {
        $this->store = $store ?? new MemoryStore($this->clock());
        $this->solver = new KnownPuzzles();
        $defaults = [
            'secret' => self::SECRET,
            'store' => $this->store,
            'clock' => $this->clock(),
            'random' => new FixedRandom($randomSeed),
            'puzzleSource' => static fn(PuzzleType $type): GeneratedPuzzle => KnownPuzzles::source($type),
            'powDifficulty' => 500,
            'onEvent' => function (KelidEvent $event): void {
                $this->events[] = $event;
            },
        ];
        $this->kelid = new Kelid(new KelidOptions(...($options + $defaults)));
    }

    /** @return Closure(): int */
    public function clock(): Closure
    {
        return fn(): int => $this->now;
    }

    public function advance(int $ms): void
    {
        $this->now += $ms;
    }

    public function lastEvent(): KelidEvent
    {
        return $this->events[array_key_last($this->events)];
    }
}
