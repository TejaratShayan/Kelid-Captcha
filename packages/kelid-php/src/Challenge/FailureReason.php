<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

/**
 * Why a solution was refused. `Expired`: it was never judged (gone, used, or issued for another
 * action or binding). `Invalid`: it was judged and failed. `Escalate` (checkbox only): valid but
 * doubtful, a puzzle is the remedy, not a refusal; it must never be shown as a failure.
 */
enum FailureReason: string
{
    case Expired = 'expired';
    case Invalid = 'invalid';
    case Escalate = 'escalate';
}
