<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

use Normalizer;
use TejaratShayan\Kelid\Support\JsLowerCase;

/** Who is acting. The address is required; the rest sharpens the picture when known. */
final readonly class RiskKeys
{
    /**
     * @param string $ip client address
     * @param string|null $account the account being attacked or used (user id, or the normalised username)
     * @param string|null $subject what the client claims to try: username, phone number, ... (enumeration detection)
     */
    public function __construct(
        public string $ip,
        public ?string $account = null,
        public ?string $subject = null,
    ) {}

    /**
     * Account and subject are attacker-chosen strings: `Bob`, ` bob ` and a full-width spelling of
     * `bob` must land on the counters of `bob`, otherwise a guesser dodges its own failure window by
     * changing the spelling. Mirrors `normalize('NFKC').trim().toLowerCase()` of the Node server.
     */
    public function canonical(): self
    {
        return new self($this->ip, self::canon($this->account), self::canon($this->subject));
    }

    private static function canon(?string $value): ?string
    {
        if ($value === null) {
            return null;
        }

        return JsLowerCase::of(self::trim(self::normalize(mb_scrub($value, 'UTF-8'))));
    }

    private static function normalize(string $text): string
    {
        if (!class_exists('Normalizer')) {
            return self::foldWidth($text);
        }
        /** @var string|false $normalized */
        $normalized = Normalizer::normalize($text, Normalizer::FORM_KC);

        return $normalized === false ? $text : $normalized;
    }

    /**
     * Without ext-intl only the compatibility forms most used to disguise a spelling are folded:
     * full-width ASCII (U+FF01..U+FF5E) and the ideographic space. Install ext-intl for full NFKC.
     */
    private static function foldWidth(string $text): string
    {
        $folded = preg_replace_callback(
            '/[\x{FF01}-\x{FF5E}\x{3000}]/u',
            static fn(array $m): string => $m[0] === "\u{3000}" ? ' ' : (string) mb_chr(mb_ord($m[0], 'UTF-8') - 0xFEE0, 'UTF-8'),
            $text,
        );

        return $folded ?? $text;
    }

    /** `String.prototype.trim`: ECMAScript white space and line terminators (not NUL). */
    public static function trim(string $value): string
    {
        $trimmed = preg_replace('/^[\t\n\x0B\f\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]+|[\t\n\x0B\f\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]+$/u', '', $value);

        return $trimmed ?? $value;
    }
}
