<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

/**
 * What happened, for metrics and logs. Never contains the answer or a user identifier.
 *
 * `event` is `challenge` or `verify`. `type` is a puzzle type value, `accessible` or `none`.
 * For `verify`, `outcome` is one of `ok`, `unknown` (no such challenge), `mismatch`, `malformed`,
 * `level`, `tampered`, `pow`, `wrong`, `too-fast`, `trace`, `escalate`; `finding` (logs only) names
 * the motion check that fired for `trace` and `escalate`.
 */
final readonly class KelidEvent
{
    public function __construct(
        public string $event,
        public string $type,
        public ?string $outcome = null,
        public ?string $finding = null,
    ) {}
}
