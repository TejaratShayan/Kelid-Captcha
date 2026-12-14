<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Challenge;

/** The request-side facts a solution must match to verify. */
final readonly class VerifyContext
{
    /**
     * @param string            $action      must equal the action the challenge was issued for
     * @param string|null       $bindTo      must equal the binding it was issued with
     * @param Level             $required    the level the caller requires; a solved higher level satisfies a lower requirement, never the other way round
     * @param list<string>|null $softContext must equal the `softContext` of a checkbox challenge, otherwise the verdict is `escalate`
     */
    public function __construct(
        public string $action,
        public ?string $bindTo = null,
        public Level $required = Level::Captcha,
        public ?array $softContext = null,
    ) {}
}
