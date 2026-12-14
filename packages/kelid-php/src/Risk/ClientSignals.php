<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

/**
 * Signals the browser sends with a request (`@tejaratshayan/kelid-web` collects them). All are hints
 * from an untrusted client: they can only make a request look MORE suspicious to a careless
 * attacker, never replace the server-side counters. `null` means "not sent".
 */
final readonly class ClientSignals
{
    /**
     * @param string|null $deviceId stable per-browser id (a random value kept in local storage)
     * @param int|float|null $fillTimeMs milliseconds between the form being shown and being submitted
     * @param bool|null $webdriver `navigator.webdriver` or known automation runtime globals
     * @param bool|null $untrusted synthetic JS-dispatched events (`event.isTrusted === false`) were observed
     * @param bool|null $tampered stealth / headless browser integrity anomalies were detected
     * @param bool|null $hidden activated while the document was hidden
     * @param bool|null $jsOk the client script ran at all (plain HTTP bots do not send it)
     */
    public function __construct(
        public ?string $deviceId = null,
        public int|float|null $fillTimeMs = null,
        public ?bool $webdriver = null,
        public ?bool $untrusted = null,
        public ?bool $tampered = null,
        public ?bool $hidden = null,
        public ?bool $jsOk = null,
    ) {}
}
