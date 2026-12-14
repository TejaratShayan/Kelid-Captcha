<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * The prompt languages and glyph outlines available to the `icons` puzzle. An instance holds the
 * built-in `en` and `fa` prompts and the Vazirmatn glyph table, plus whatever the application
 * registers (extra locales, extra glyph outlines). Unknown locales fall back to `en`.
 *
 * @phpstan-import-type PromptGlyph from PromptGlyphData
 */
final class PromptRegistry
{
    /** @var array<string, PromptSpec> */
    private array $locales = [];

    /** @var array<int, PromptGlyph> */
    private array $extraGlyphs = [];

    private readonly PromptSpec $english;
    private readonly PromptSpec $persian;

    public function __construct()
    {
        $this->persian = new PromptSpec('به ترتیب لمس کنید', ['۱', '۲', '۳', '۴'], true);
        $this->english = new PromptSpec('Tap in order', ['1', '2', '3', '4'], false);
    }

    /**
     * Registers a custom prompt (optionally with extra glyph outlines). A blank code is ignored.
     *
     * @param PromptSpec|array{text: string, digits: list<string>, rtl?: bool, glyphs?: array<int, PromptGlyph>} $spec
     */
    public function registerLocale(string $code, PromptSpec|array $spec): void
    {
        $key = strtolower(trim($code));
        if ($key === '') {
            return;
        }
        $spec = $spec instanceof PromptSpec ? $spec : PromptSpec::fromArray($spec);
        $this->registerGlyphs($spec->glyphs);
        $this->locales[$key] = $spec;
    }

    /**
     * Registers additional glyph outlines (keyed by Unicode code point).
     *
     * @param array<int, PromptGlyph> $glyphs
     */
    public function registerGlyphs(array $glyphs): void
    {
        foreach ($glyphs as $code => $glyph) {
            $this->extraGlyphs[(int) $code] = $glyph;
        }
    }

    /** The prompt of a locale: a registered one (full tag, then its primary part), else `fa`, else `en`. */
    public function resolve(string $locale): PromptSpec
    {
        $key = strtolower(trim($locale));
        $primary = explode('-', $key)[0];

        return $this->locales[$key]
            ?? $this->locales[$primary]
            ?? ($primary === 'fa' ? $this->persian : $this->english);
    }

    /**
     * Outline of a code point: a registered glyph, else a built-in one, else the blank space
     * glyph.
     *
     * @return PromptGlyph
     */
    public function glyph(int $codePoint): array
    {
        return $this->extraGlyphs[$codePoint]
            ?? PromptGlyphData::GLYPHS[$codePoint]
            ?? PromptGlyphData::GLYPHS[0x20];
    }
}
