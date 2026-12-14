<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Gate;

/**
 * Marks "the request carried no solution", which differs from a solution that is `null` (a
 * `kelid: null` in the body is a malformed answer and counts as a failed attempt, as in Node).
 */
enum NoSolution
{
    case Absent;
}
