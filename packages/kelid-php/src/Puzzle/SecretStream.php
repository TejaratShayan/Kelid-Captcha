<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Deterministic stream of floats in [0, 1) from a secret (HMAC-SHA256 in counter mode): the
 * randomness of {@see Style::derive()}.
 *
 * @internal
 */
final class SecretStream
{
    private int $counter = 0;
    private string $block = '';
    private int $at = 0;

    public function __construct(private readonly string $key) {}

    public function float(): float
    {
        if ($this->at + 4 > strlen($this->block)) {
            $this->block = hash_hmac('sha256', 'kelid/style/v1/' . $this->counter, $this->key, true);
            ++$this->counter;
            $this->at = 0;
        }
        /** @var array{1: int} $value */
        $value = unpack('N', $this->block, $this->at);
        $this->at += 4;

        return $value[1] / 4294967296.0;
    }

    public function between(float|int $min, float|int $max): float
    {
        return $min + $this->float() * ($max - $min);
    }
}
