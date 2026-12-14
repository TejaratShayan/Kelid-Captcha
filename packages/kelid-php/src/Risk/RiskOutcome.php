<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/** How an attempt ended, reported to {@see Risk::recordOutcome()}. */
enum RiskOutcome: string
{
    case Success = 'success';
    case Failure = 'failure';
}
