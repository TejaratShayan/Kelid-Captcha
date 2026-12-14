<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use InvalidArgumentException;

/**
 * The prompt drawn into the `icons` picture for one language: the sentence, the four digits that
 * number the icons, the reading direction and optional extra glyph outlines (Unicode code point
 * to glyph) needed by the text or the digits.
 *
 * @phpstan-import-type PromptGlyph from PromptGlyphData
 */
final readonly class PromptSpec
{
    /**
     * @param list<string>          $digits exactly four strings, the numbering of the icons
     * @param array<int, PromptGlyph> $glyphs
     */
    public function __construct(
        public string $text,
        public array $digits,
        public bool $rtl = false,
        public array $glyphs = [],
    ) {
        if (count($digits) !== 4) {
            throw new InvalidArgumentException('a prompt needs exactly four digits');
        }
    }

    /**
     * @param array{text: string, digits: list<string>, rtl?: bool, glyphs?: array<int, PromptGlyph>} $spec
     */
    public static function fromArray(array $spec): self
    {
        return new self($spec['text'], $spec['digits'], $spec['rtl'] ?? false, $spec['glyphs'] ?? []);
    }
}
