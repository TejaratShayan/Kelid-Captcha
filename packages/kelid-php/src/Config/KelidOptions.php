<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Config;

use Closure;
use SensitiveParameter;
use TejaratShayan\Kelid\Challenge\KelidEvent;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Motion\TraceLimits;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\PuzzleGenerator;
use TejaratShayan\Kelid\Random\RandomInterface;
use TejaratShayan\Kelid\Store\StoreInterface;

/**
 * Options of {@see \TejaratShayan\Kelid\Kelid}. Validation happens in the Kelid constructor and
 * throws {@see \TejaratShayan\Kelid\Exception\ConfigException}.
 */
final readonly class KelidOptions
{
    /**
     * @param string                                    $secret               signs challenges and protects the stored answers (16+ bytes, keep it private)
     * @param int                                       $ttlSeconds           lifetime of a challenge, 10 to 3600
     * @param list<PuzzleType>|null                     $types                puzzle types in rotation (default: all except `scale`)
     * @param string                                    $locale               language of the prompt drawn into the `icons` picture (`en`, `fa` or a registered one)
     * @param bool                                      $accessible           opt-in non-visual text challenge (WCAG); easier for LLM solvers, off by default
     * @param string|null                               $styleSecret          per-deployment look; default derived from `$secret` with HKDF
     * @param int|false                                 $powDifficulty        largest secret number of the proof of work (expected work: half of it); `false` switches proof of work off
     * @param bool                                      $trace                motion check on or off
     * @param TraceLimits|null                          $traceLimits          tuned motion check rules
     * @param bool                                      $detectTraceReplay    block replayed pointer traces
     * @param int                                       $minSolveMs           an answer sooner than this after issue is a script
     * @param bool                                      $checkbox             opt-in "I am not a robot" level (needs proof of work)
     * @param int                                       $checkboxMinElapsedMs a box activated sooner than this after it was shown is answered with `escalate`
     * @param PuzzleGenerator|null                      $generator            custom drawing (style, painters, renderers); default: built from `$styleSecret` and `$locale`
     * @param (Closure(): int)|null                     $clock                clock in epoch milliseconds (tests)
     * @param RandomInterface|null                      $random               randomness for ids, salts and the choice of type (tests)
     * @param (Closure(KelidEvent): void)|null          $onEvent              observability hook; exceptions in it are swallowed
     * @param (Closure(PuzzleType): GeneratedPuzzle)|null $puzzleSource       test seam that replaces the drawing
     */
    public function __construct(
        #[SensitiveParameter]
        public string $secret,
        public StoreInterface $store,
        public int $ttlSeconds = 120,
        public ?array $types = null,
        public string $locale = 'en',
        public bool $accessible = false,
        #[SensitiveParameter]
        public ?string $styleSecret = null,
        public int|false $powDifficulty = 100_000,
        public bool $trace = true,
        public ?TraceLimits $traceLimits = null,
        public bool $detectTraceReplay = true,
        public int $minSolveMs = 800,
        public bool $checkbox = false,
        public int $checkboxMinElapsedMs = 400,
        public ?PuzzleGenerator $generator = null,
        public ?Closure $clock = null,
        public ?RandomInterface $random = null,
        public ?Closure $onEvent = null,
        public ?Closure $puzzleSource = null,
    ) {}
}
