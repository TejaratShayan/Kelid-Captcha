<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

/**
 * What a challenge asks for: proof of work only, an "I am not a robot" checkbox (proof of work plus
 * a click that is checked server side; opt-in), or a puzzle (and proof of work). A solved higher
 * level satisfies a lower requirement, never the other way round.
 */
enum Level: string
{
    case Pow = 'pow';
    case Checkbox = 'checkbox';
    case Captcha = 'captcha';

    /** Rank of the level: `pow` 0, `checkbox` 1, `captcha` 2. */
    public function rank(): int
    {
        return match ($this) {
            self::Pow => 0,
            self::Checkbox => 1,
            self::Captcha => 2,
        };
    }

    /** Does a solved challenge of this level satisfy a requirement of `$required`? */
    public function satisfies(self $required): bool
    {
        return $this->rank() >= $required->rank();
    }
}
