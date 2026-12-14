<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/**
 * What the application must do before letting an action through. `Checkbox` is never returned by
 * {@see RiskScore::levelFor()}: the gate derives it from the score when the checkbox level is
 * enabled.
 */
enum RiskLevel: string
{
    case Allow = 'allow';
    case Pow = 'pow';
    case Checkbox = 'checkbox';
    case Captcha = 'captcha';
    case Block = 'block';
}
