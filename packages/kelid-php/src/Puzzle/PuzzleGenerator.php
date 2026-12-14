<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use Closure;
use InvalidArgumentException;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Puzzle\Types\Gobang;
use TejaratShayan\Kelid\Puzzle\Types\Icons;
use TejaratShayan\Kelid\Puzzle\Types\Keypath;
use TejaratShayan\Kelid\Puzzle\Types\Odd;
use TejaratShayan\Kelid\Puzzle\Types\Pair;
use TejaratShayan\Kelid\Puzzle\Types\Ring;
use TejaratShayan\Kelid\Puzzle\Types\Rotate;
use TejaratShayan\Kelid\Puzzle\Types\Scale;
use TejaratShayan\Kelid\Puzzle\Types\Shadow;
use TejaratShayan\Kelid\Puzzle\Types\Slider;
use TejaratShayan\Kelid\Puzzle\Types\Swap;

/**
 * Draws puzzle images: dispatches a {@see PuzzleType} to its generator.
 *
 * Differences from the Node implementation, on purpose:
 *  - There is no worker pool, no queue and no `maxPending` / `BusyException`. A PHP request runs
 *    synchronously on its own process or thread (PHP-FPM, Swoole workers, RoadRunner workers each
 *    have their own memory), so there is no shared event loop that a CPU-bound generation could
 *    starve, and limiting how many generations run at once is the job of the web server
 *    (`pm.max_children`, rate limiting). The optional concurrency guard of the Node `PuzzleGenerator`
 *    is therefore not needed.
 *  - Custom renderers are plain synchronous closures (no promises).
 *
 * Customisation, kept from the reference: extra or replacement background `painters`, a per-type
 * `renderers` override, the installation's {@see StyleProfile}, the default prompt `locale` and the
 * {@see PromptRegistry} that holds the prompt locales and glyph names of the `icons` puzzle.
 */
final class PuzzleGenerator
{
    private readonly StyleProfile $style;
    private readonly ?CustomPainters $customPainters;
    private readonly PromptRegistry $registry;

    /**
     * @param array<string, Closure(Rng, string): GeneratedPuzzle> $renderers custom renderer per puzzle type value (`'slider'`, ...)
     * @param list<Closure(Raster, Rng, list<array{int|float, int|float, int|float}>): void> $painters additional or replacement background scene painters
     * @param bool $replacePainters when true, only `$painters` are used for backgrounds
     * @param string $locale default prompt locale of the `icons` puzzle
     */
    public function __construct(
        ?StyleProfile $style = null,
        private readonly string $locale = 'en',
        array $painters = [],
        bool $replacePainters = false,
        private readonly array $renderers = [],
        ?PromptRegistry $registry = null,
    ) {
        if ($locale === '') {
            throw new InvalidArgumentException('The prompt locale must not be empty.');
        }
        foreach ($renderers as $type => $renderer) {
            if (PuzzleType::tryFrom((string) $type) === null) {
                throw new InvalidArgumentException(sprintf('Unknown puzzle type "%s" for a custom renderer.', (string) $type));
            }
        }
        $this->style = $style ?? Style::default();
        $this->customPainters = $painters !== [] ? new CustomPainters($painters, $replacePainters) : null;
        $this->registry = $registry ?? new PromptRegistry();
    }

    /**
     * Draws one puzzle with a fresh random source (CSPRNG).
     */
    public function generate(PuzzleType $type): GeneratedPuzzle
    {
        return $this->generateWith($type, new Rng($this->style, $this->customPainters));
    }

    /**
     * Draws one puzzle from the given random source (a seeded subclass in tests; the production
     * path is {@see generate()}).
     */
    public function generateWith(PuzzleType $type, Rng $rng): GeneratedPuzzle
    {
        $custom = $this->renderers[$type->value] ?? null;
        if ($custom !== null) {
            return $custom($rng, $this->locale);
        }

        return match ($type) {
            PuzzleType::Slider => Slider::generate($rng),
            PuzzleType::Rotate => Rotate::generate($rng),
            PuzzleType::Icons => Icons::generate($rng, $this->locale, $this->registry),
            PuzzleType::Swap => Swap::generate($rng),
            PuzzleType::Pair => Pair::generate($rng),
            PuzzleType::Shadow => Shadow::generate($rng),
            PuzzleType::Ring => Ring::generate($rng),
            PuzzleType::Gobang => Gobang::generate($rng),
            PuzzleType::Odd => Odd::generate($rng),
            PuzzleType::Scale => Scale::generate($rng),
            PuzzleType::Keypath => Keypath::generate($rng),
        };
    }

    public function style(): StyleProfile
    {
        return $this->style;
    }

    public function registry(): PromptRegistry
    {
        return $this->registry;
    }
}
