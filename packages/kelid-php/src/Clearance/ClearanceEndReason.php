<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Clearance;

/** Why a clearance ended. */
enum ClearanceEndReason: string
{
    case Automation = 'automation';
    case AttackMode = 'attack-mode';
    case ScoreRise = 'score-rise';
    case NewFailures = 'new-failures';
    case Budget = 'budget';
    case Block = 'block';
    case Manual = 'manual';
}
