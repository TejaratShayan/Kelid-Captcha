<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Outline family of a slider piece / gap (declaration order is the reference PIECE_KINDS order).
 */
enum PieceKind: string
{
    case Jigsaw = 'jigsaw';
    case Polygon = 'polygon';
    case Star = 'star';
    case Blob = 'blob';
}
