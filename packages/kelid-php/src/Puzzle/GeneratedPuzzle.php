<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use TejaratShayan\Kelid\Challenge\PuzzleType;

/**
 * A generated puzzle: PNG bytes for the client plus the secret answer.
 *
 * `answer` is the plain array the server keeps to judge the solution (it never leaves the server).
 * Its shape per `kind` is documented in {@see PuzzleAnswer}; the key order of the reference
 * implementation is kept, because the answer is signed over its JSON form.
 */
final readonly class GeneratedPuzzle
{
    /**
     * @param string                           $image       raw PNG bytes
     * @param string|null                      $piece       raw PNG bytes of the slider piece
     * @param list<array{x: int|float, y: int|float}>|null $decoys slider: top-left corners of the decoy holes (tests only; never stored or sent)
     * @param array<string, mixed>             $answer
     */
    public function __construct(
        public PuzzleType $type,
        public string $image,
        public int $width,
        public int $height,
        public array $answer,
        public ?string $piece = null,
        public ?int $pieceWidth = null,
        public ?int $pieceHeight = null,
        public ?array $decoys = null,
        public ?int $count = null,
        public ?int $columns = null,
        public ?int $rows = null,
    ) {}
}
