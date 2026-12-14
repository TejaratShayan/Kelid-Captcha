<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

use JsonSerializable;

/**
 * What the server sends to the browser. Pictures are `data:image/png;base64,...` URLs; nothing in it
 * reveals the answer. The JSON form ({@see toArray()}) is the wire format the `<kelid-captcha>`
 * element consumes, with the exact key order of the Node server.
 */
final readonly class IssuedChallenge implements JsonSerializable
{
    /**
     * @param array{algorithm: string, salt: string, challenge: string, maxNumber: int, signature: string}|null $pow
     */
    public function __construct(
        public string $id,
        public Level $level,
        public string $issuedAt,
        public string $expiresAt,
        public ?PuzzleType $type = null,
        public bool $accessible = false,
        public ?string $prompt = null,
        public ?string $image = null,
        public ?string $piece = null,
        public ?int $width = null,
        public ?int $height = null,
        public ?int $pieceWidth = null,
        public ?int $pieceHeight = null,
        public ?int $count = null,
        public ?int $columns = null,
        public ?int $rows = null,
        public ?array $pow = null,
    ) {}

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        $out = ['id' => $this->id, 'level' => $this->level->value];
        if ($this->accessible) {
            $out['accessible'] = true;
            $out['prompt'] = $this->prompt;
        }
        if ($this->type !== null) {
            $out['type'] = $this->type->value;
            $out['image'] = $this->image;
            $out['width'] = $this->width;
            $out['height'] = $this->height;
        }
        foreach (['piece' => $this->piece, 'pieceWidth' => $this->pieceWidth, 'pieceHeight' => $this->pieceHeight, 'count' => $this->count, 'columns' => $this->columns, 'rows' => $this->rows] as $key => $value) {
            if ($value !== null) {
                $out[$key] = $value;
            }
        }
        if ($this->pow !== null) {
            $out['pow'] = $this->pow;
        }
        $out['issuedAt'] = $this->issuedAt;
        $out['expiresAt'] = $this->expiresAt;

        return $out;
    }

    /** @return array<string, mixed> */
    public function jsonSerialize(): array
    {
        return $this->toArray();
    }
}
