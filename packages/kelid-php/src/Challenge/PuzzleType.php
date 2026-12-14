<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

/** The 11 built-in puzzle types (declaration order is the reference KELID_TYPES order). */
enum PuzzleType: string
{
    case Slider = 'slider';
    case Rotate = 'rotate';
    case Icons = 'icons';
    case Swap = 'swap';
    case Pair = 'pair';
    case Shadow = 'shadow';
    case Ring = 'ring';
    case Gobang = 'gobang';
    case Odd = 'odd';
    case Scale = 'scale';
    case Keypath = 'keypath';

    /**
     * Types used when none are configured: every built-in type except `scale`. A scale answer is one
     * number, so a blind guess hits about 10% of the time whatever the tolerance; opt in explicitly
     * and only together with tight attempt limits.
     *
     * @return list<self>
     */
    public static function defaults(): array
    {
        return array_values(array_filter(self::cases(), static fn(self $type): bool => $type !== self::Scale));
    }
}
