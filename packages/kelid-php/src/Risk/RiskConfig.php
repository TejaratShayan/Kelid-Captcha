<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

use TejaratShayan\Kelid\Exception\ConfigException;

/**
 * Tunable weights and thresholds of the risk engine. Score bands: `allow` below `pow`, `pow` from
 * `pow`, `captcha` from `captcha`, `block` from `block`.
 *
 * One failed attempt is counted per account, IP, /24 prefix and device at once, so the weights are
 * chosen for the SUM. With the defaults (known device, one account): the 1st failure is allowed,
 * the 2nd needs proof of work, the 3rd and 4th a puzzle, the 5th within 15 minutes is blocked; a
 * new device is one step stricter. Bots are caught earlier by the client signals and by many
 * distinct accounts from one address or device.
 *
 * Build one with {@see self::default()} or {@see self::resolve()} (deep-partial overrides, same
 * validation as the Node server).
 */
final readonly class RiskConfig
{
    /**
     * @param int|float $minFillTimeMs a form filled faster than this is not a human
     * @param int|float $degradedPenalty points added when the counters could not be read (store outage): fail safe, stricter
     * @param int|float $blockRetryAfterSeconds `Retry-After` of a `block` decision
     * @param int|float $maxTrackedEntries most entries kept per failure window (counts above it add nothing anyway)
     * @param int|float $maxKnownDevices known devices remembered per account
     */
    public function __construct(
        public RiskThresholds $thresholds,
        public RiskFactors $factors,
        public RiskSignalWeights $signals,
        public RiskCheckbox $checkbox,
        public int|float $minFillTimeMs,
        public RiskAttackMode $attackMode,
        public int|float $degradedPenalty,
        public int|float $blockRetryAfterSeconds,
        public int|float $maxTrackedEntries,
        public int|float $maxKnownDevices,
    ) {}

    /**
     * The documented defaults, as a nested array (the shape overrides are merged into).
     *
     * @return array<string, mixed>
     */
    private static function defaults(): array
    {
        return [
            'thresholds' => ['pow' => 30, 'captcha' => 60, 'block' => 90],
            'factors' => [
                'accountFailures15m' => ['perUnit' => 7, 'cap' => 60],
                'accountFailures24h' => ['perUnit' => 3, 'cap' => 30],
                'ipFailures15m' => ['perUnit' => 4, 'cap' => 45],
                'ipFailures24h' => ['perUnit' => 1, 'cap' => 20],
                'ipPrefixFailures15m' => ['perUnit' => 1, 'cap' => 30],
                'deviceFailures15m' => ['perUnit' => 4, 'cap' => 40],
                'ipVelocity1m' => ['perUnit' => 2, 'cap' => 30],
                'distinctSubjectsPerIp' => ['perUnit' => 3, 'cap' => 50],
                'distinctSubjectsPerDevice' => ['perUnit' => 4, 'cap' => 40],
            ],
            'signals' => [
                'newDevice' => 15,
                'fastFill' => 25,
                // A client that declares automation, or sends synthetic events, reaches the puzzle
                // level on its own (captcha threshold 60): a bot that admits it is one gets no
                // cheaper path.
                'webdriver' => 60,
                'untrusted' => 60,
                'tampered' => 60,
                'missingJs' => 30,
                'automationUserAgent' => 40,
                'noDevice' => 5,
            ],
            'checkbox' => ['threshold' => 45, 'assistedMargin' => 10],
            'minFillTimeMs' => 800,
            'attackMode' => ['failuresThreshold' => 300, 'windowMinutes' => 5, 'scoreBoost' => 30],
            'degradedPenalty' => 30,
            'blockRetryAfterSeconds' => 300,
            'maxTrackedEntries' => 200,
            'maxKnownDevices' => 20,
        ];
    }

    /** The documented defaults. */
    public static function default(): self
    {
        return self::fromArray(self::defaults());
    }

    /**
     * Merges overrides into the defaults and validates the result.
     *
     * @param array<array-key, mixed> $overrides deep-partial overrides keyed like {@see self::toArray()}
     *
     * @throws ConfigException on an unknown key, a value that is not a finite number >= 0, or an
     *                         inconsistent combination (same messages as the Node server)
     */
    public static function resolve(array $overrides = []): self
    {
        /** @var array<string, mixed> $merged */
        $merged = self::merge(self::defaults(), $overrides, 'risk');
        $config = self::fromArray($merged);

        $t = $config->thresholds;
        if (!($t->pow >= 1 && $t->pow < $t->captcha && $t->captcha < $t->block)) {
            throw new ConfigException('risk thresholds must satisfy 1 <= pow < captcha < block');
        }
        if ($config->attackMode->windowMinutes < 1 || $config->attackMode->windowMinutes > 30) {
            throw new ConfigException('risk attackMode.windowMinutes must be between 1 and 30');
        }
        if ($config->maxTrackedEntries < 10) {
            throw new ConfigException('risk maxTrackedEntries must be at least 10');
        }

        return $config;
    }

    /**
     * The config as the nested array {@see self::resolve()} accepts.
     *
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        $factors = [];
        foreach ($this->factors->all() as $name => $factor) {
            $factors[$name] = ['perUnit' => $factor->perUnit, 'cap' => $factor->cap];
        }

        return [
            'thresholds' => [
                'pow' => $this->thresholds->pow,
                'captcha' => $this->thresholds->captcha,
                'block' => $this->thresholds->block,
            ],
            'factors' => $factors,
            'signals' => [
                'newDevice' => $this->signals->newDevice,
                'fastFill' => $this->signals->fastFill,
                'webdriver' => $this->signals->webdriver,
                'untrusted' => $this->signals->untrusted,
                'tampered' => $this->signals->tampered,
                'missingJs' => $this->signals->missingJs,
                'automationUserAgent' => $this->signals->automationUserAgent,
                'noDevice' => $this->signals->noDevice,
            ],
            'checkbox' => [
                'threshold' => $this->checkbox->threshold,
                'assistedMargin' => $this->checkbox->assistedMargin,
            ],
            'minFillTimeMs' => $this->minFillTimeMs,
            'attackMode' => [
                'failuresThreshold' => $this->attackMode->failuresThreshold,
                'windowMinutes' => $this->attackMode->windowMinutes,
                'scoreBoost' => $this->attackMode->scoreBoost,
            ],
            'degradedPenalty' => $this->degradedPenalty,
            'blockRetryAfterSeconds' => $this->blockRetryAfterSeconds,
            'maxTrackedEntries' => $this->maxTrackedEntries,
            'maxKnownDevices' => $this->maxKnownDevices,
        ];
    }

    /**
     * Deep merge of `$override` into `$base` with the validation of the Node `merge`: numbers must
     * be finite and >= 0, objects must be arrays with only known keys.
     */
    private static function merge(mixed $base, mixed $override, string $path): mixed
    {
        if (\is_int($base) || \is_float($base)) {
            if ((!\is_int($override) && !\is_float($override)) || !is_finite($override) || $override < 0) {
                throw new ConfigException("risk config {$path} must be a finite number >= 0");
            }

            return $override;
        }
        if (!\is_array($base)) {
            return $base;
        }
        if (!\is_array($override)) {
            throw new ConfigException("risk config {$path} must be an object");
        }
        foreach (array_keys($override) as $key) {
            if (!\array_key_exists($key, $base)) {
                throw new ConfigException("unknown risk config key {$path}.{$key}");
            }
        }
        $out = [];
        foreach ($base as $key => $value) {
            $out[$key] = \array_key_exists($key, $override)
                ? self::merge($value, $override[$key], "{$path}.{$key}")
                : $value;
        }

        return $out;
    }

    /**
     * @param array<string, mixed> $c a fully merged config array
     */
    private static function fromArray(array $c): self
    {
        /** @var array{pow: int|float, captcha: int|float, block: int|float} $t */
        $t = $c['thresholds'];
        /** @var array<string, array{perUnit: int|float, cap: int|float}> $f */
        $f = $c['factors'];
        /** @var array<string, int|float> $s */
        $s = $c['signals'];
        /** @var array{threshold: int|float, assistedMargin: int|float} $cb */
        $cb = $c['checkbox'];
        /** @var array{failuresThreshold: int|float, windowMinutes: int|float, scoreBoost: int|float} $a */
        $a = $c['attackMode'];
        $factor = static fn(string $name): RiskFactor => new RiskFactor($f[$name]['perUnit'], $f[$name]['cap']);

        return new self(
            new RiskThresholds($t['pow'], $t['captcha'], $t['block']),
            new RiskFactors(
                $factor('accountFailures15m'),
                $factor('accountFailures24h'),
                $factor('ipFailures15m'),
                $factor('ipFailures24h'),
                $factor('ipPrefixFailures15m'),
                $factor('deviceFailures15m'),
                $factor('ipVelocity1m'),
                $factor('distinctSubjectsPerIp'),
                $factor('distinctSubjectsPerDevice'),
            ),
            new RiskSignalWeights(
                $s['newDevice'],
                $s['fastFill'],
                $s['webdriver'],
                $s['untrusted'],
                $s['tampered'],
                $s['missingJs'],
                $s['automationUserAgent'],
                $s['noDevice'],
            ),
            new RiskCheckbox($cb['threshold'], $cb['assistedMargin']),
            self::num($c['minFillTimeMs']),
            new RiskAttackMode($a['failuresThreshold'], $a['windowMinutes'], $a['scoreBoost']),
            self::num($c['degradedPenalty']),
            self::num($c['blockRetryAfterSeconds']),
            self::num($c['maxTrackedEntries']),
            self::num($c['maxKnownDevices']),
        );
    }

    private static function num(mixed $value): int|float
    {
        return \is_int($value) || \is_float($value) ? $value : 0;
    }
}
