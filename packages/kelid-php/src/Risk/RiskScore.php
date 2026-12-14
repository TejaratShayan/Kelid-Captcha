<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

use TejaratShayan\Kelid\Puzzle\Num;

/** Pure risk scoring: the same input and config always give the same result. */
final class RiskScore
{
    /** User-Agent fragments of scripts, headless browsers and HTTP libraries (case-insensitive). */
    public const AUTOMATION_UA = '~(headless|headlesschrome|phantomjs|selenium|puppeteer|playwright|python-requests|python-urllib|aiohttp|httpx|curl/|wget/|go-http-client|okhttp/[0-3]\.|java/|libwww|scrapy|node-fetch|undici|axios/|got/|superagent|mechanize|colly|deno/|bun/|postmanruntime|insomnia)~i';

    private function __construct() {}

    /** A snapshot with every counter at zero. */
    public static function emptySnapshot(): RiskSnapshot
    {
        return RiskSnapshot::empty();
    }

    /** Maps a score to the required level (never `Checkbox`: the gate derives that one). */
    public static function levelFor(int|float $score, RiskConfig $config): RiskLevel
    {
        if ($score >= $config->thresholds->block) {
            return RiskLevel::Block;
        }
        if ($score >= $config->thresholds->captcha) {
            return RiskLevel::Captcha;
        }
        if ($score >= $config->thresholds->pow) {
            return RiskLevel::Pow;
        }

        return RiskLevel::Allow;
    }

    /**
     * @param bool $degraded the counters could not be read
     */
    public static function score(
        RiskSnapshot $snapshot,
        ?ClientSignals $signals,
        ?string $userAgent,
        RiskConfig $config,
        bool $degraded = false,
    ): RiskAssessment {
        /** @var list<string> $reasons */
        $reasons = [];
        $score = 0;
        $add = static function (string $reason, int|float $points) use (&$score, &$reasons): void {
            if ($points <= 0) {
                return;
            }
            $score += $points;
            $reasons[] = $reason;
        };

        foreach ($config->factors->all() as $name => $factor) {
            // One subject is the normal case: only the subjects beyond the first count.
            $count = $snapshot->counter($name);
            $units = str_starts_with($name, 'distinctSubjects') ? max(0, $count - 1) : $count;
            $add($name, min($factor->cap, $units * $factor->perUnit));
        }

        $weights = $config->signals;
        if ($snapshot->accountHasDevices) {
            if ($signals?->deviceId === null) {
                $add('noDevice', $weights->noDevice);
            } elseif (!$snapshot->deviceKnown) {
                $add('newDevice', $weights->newDevice);
            }
        }
        if ($signals?->fillTimeMs !== null && $signals->fillTimeMs < $config->minFillTimeMs) {
            $add('fastFill', $weights->fastFill);
        }
        if ($signals?->webdriver === true) {
            $add('webdriver', $weights->webdriver);
        }
        if ($signals?->untrusted === true) {
            $add('untrusted', $weights->untrusted);
        }
        if ($signals?->tampered === true) {
            $add('tampered', $weights->tampered);
        }
        // A browser client always runs the probe; plain HTTP bots do not send the signal at all.
        if ($signals?->jsOk !== true) {
            $add('missingJs', $weights->missingJs);
        }
        if ($userAgent === null || $userAgent === '' || preg_match(self::AUTOMATION_UA, $userAgent) === 1) {
            $add('automationUserAgent', $weights->automationUserAgent);
        }

        $underAttack = $snapshot->clusterFailures >= $config->attackMode->failuresThreshold;
        if ($underAttack) {
            $add('attackMode', $config->attackMode->scoreBoost);
        }
        if ($degraded) {
            $add('degraded', $config->degradedPenalty);
        }

        $rounded = Num::round($score);

        return new RiskAssessment($rounded, self::levelFor($rounded, $config), $reasons, $underAttack, $degraded);
    }
}
