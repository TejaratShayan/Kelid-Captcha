<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Risk;

use Closure;
use RuntimeException;
use TejaratShayan\Kelid\Http\IpPrefix;
use TejaratShayan\Kelid\Store\KeyHash;
use TejaratShayan\Kelid\Store\StoreInterface;
use Throwable;

/**
 * Adaptive risk engine: turns recent behaviour around an action into a score and a level
 * (`allow` | `pow` | `captcha` | `block`), see {@see RiskConfig} for the weights.
 *
 * Store layout (all keys expire; identical to the Node server so both can share one store):
 * failure windows per account, IP, /24 prefix and device; a velocity window per action and IP;
 * sets of distinct subjects per IP and device; the known devices of an account; per-minute failure
 * counters for the attack switch. Every update is a commutative add or an atomic store operation,
 * so concurrent requests never lose a count. Identifiers are hashed before they reach the store.
 *
 * Store errors never escape {@see self::assess()} and {@see self::recordOutcome()}: they go to
 * `$onError` and the assessment is degraded (stricter) instead.
 */
final class Risk
{
    private const MINUTE_MS = 60_000;
    private const DAY_SECONDS = 86_400;
    private const WINDOW_15M_MS = 15 * self::MINUTE_MS;
    private const WINDOW_24H_MS = 24 * 60 * self::MINUTE_MS;
    private const KNOWN_DEVICE_TTL_SECONDS = 90 * self::DAY_SECONDS;
    private const DISTINCT_CAP = 1000;

    public readonly RiskConfig $config;

    /** @var Closure(): int */
    private readonly Closure $clock;

    /**
     * @param RiskConfig|array<array-key, mixed> $config a resolved config, or deep-partial overrides of the defaults (see {@see RiskConfig::resolve()})
     * @param (Closure(): int)|null $clock current time in milliseconds
     * @param (Closure(Throwable): void)|null $onError receives store errors (logging)
     */
    public function __construct(
        private readonly StoreInterface $store,
        RiskConfig|array $config = [],
        ?Closure $clock = null,
        private readonly ?Closure $onError = null,
    ) {
        $this->config = $config instanceof RiskConfig ? $config : RiskConfig::resolve($config);
        $this->clock = $clock ?? static fn(): int => (int) (microtime(true) * 1000);
    }

    /**
     * Scores the attempt and counts it (velocity and distinct-subject statistics include this
     * request). Call before doing the work; report the result with {@see self::recordOutcome()}. A
     * store outage does not throw: the assessment is computed from the client signals alone, gets
     * `degradedPenalty` points (stricter) and is flagged `degraded`.
     */
    public function assess(string $action, RiskKeys $keys, ?RiskContext $context = null): RiskAssessment
    {
        $keys = $keys->canonical();
        $snapshot = RiskSnapshot::empty();
        $degraded = false;
        try {
            $snapshot = $this->readSnapshot($action, $keys, $context?->signals?->deviceId);
        } catch (Throwable $error) {
            $degraded = true;
            $this->report($error);
        }

        return RiskScore::score($snapshot, $context?->signals, $context?->userAgent, $this->config, $degraded);
    }

    /**
     * Reports how the attempt ended. A failure raises the future scores of the account, address,
     * network prefix and device; a success forgets the failures counted against the account and
     * remembers the device as trusted for it. Best effort: never throws.
     */
    public function recordOutcome(string $action, RiskKeys $keys, RiskOutcome $outcome, ?RiskContext $context = null): void
    {
        $keys = $keys->canonical();
        $now = ($this->clock)();
        $device = $context?->signals?->deviceId;
        try {
            if ($outcome === RiskOutcome::Failure) {
                // The failure windows keep 24 h of history; counts above the cap add no score anyway.
                foreach ($this->failureKeys($keys, $device) as $key) {
                    $this->store->windowAdd($key, $now, self::WINDOW_24H_MS + self::MINUTE_MS, (int) $this->config->maxTrackedEntries);
                }
                $this->store->incr($this->clusterKey($now), ((int) $this->config->attackMode->windowMinutes + 1) * 60);
            } elseif ($keys->account !== null) {
                // The legitimate owner got in: forget the failures counted against the account and
                // trust the device for it.
                $this->store->del('risk:fail:acct:' . KeyHash::of($keys->account));
                if ($device !== null) {
                    $this->store->distinctAdd(
                        'risk:devices:' . KeyHash::of($keys->account),
                        KeyHash::of($device),
                        self::KNOWN_DEVICE_TTL_SECONDS,
                        (int) $this->config->maxKnownDevices,
                    );
                }
            }
        } catch (Throwable $error) {
            $this->report($error);
        }
    }

    /**
     * Failures counted against the account, device or address since `$sinceMs`.
     *
     * @throws Throwable when the store fails
     */
    public function failuresSince(RiskKeys $keys, ?RiskContext $context, int $sinceMs): int
    {
        $keys = $keys->canonical();
        $dimensions = [
            ['acct', $keys->account],
            ['ip', $keys->ip],
            ['dev', $context?->signals?->deviceId],
        ];
        $max = 0;
        foreach ($dimensions as [$dimension, $id]) {
            if ($id !== null) {
                // One failed attempt is counted in every dimension: the largest one is the number of attempts.
                $max = max($max, $this->store->windowCount('risk:fail:' . $dimension . ':' . KeyHash::of($id), $sinceMs));
            }
        }

        return $max;
    }

    /** True when cluster-wide failures in the attack window have crossed `attackMode.failuresThreshold`. */
    public function isUnderAttack(): bool
    {
        $now = ($this->clock)();
        try {
            $buckets = [];
            for ($minute = 0; $minute < (int) $this->config->attackMode->windowMinutes; ++$minute) {
                $buckets[] = $this->store->get($this->clusterKey($now - $minute * self::MINUTE_MS));
            }

            return $this->sumCluster($buckets) >= $this->config->attackMode->failuresThreshold;
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * @return list<string>
     */
    private function failureKeys(RiskKeys $keys, ?string $device): array
    {
        $out = [];
        foreach ([['acct', $keys->account], ['ip', $keys->ip], ['prefix', IpPrefix::of($keys->ip)], ['dev', $device]] as [$dimension, $id]) {
            if ($id !== null) {
                $out[] = 'risk:fail:' . $dimension . ':' . KeyHash::of($id);
            }
        }

        return $out;
    }

    private function clusterKey(int $timeMs): string
    {
        return 'risk:cluster:' . (int) floor($timeMs / self::MINUTE_MS);
    }

    private function readSnapshot(string $action, RiskKeys $keys, ?string $device): RiskSnapshot
    {
        $now = ($this->clock)();
        $store = $this->store;
        $count = static fn(string $dimension, ?string $id, int $since): int => $id === null
            ? 0
            : $store->windowCount('risk:fail:' . $dimension . ':' . KeyHash::of($id), $since);

        // This attempt counts towards velocity and the distinct-subject statistics.
        $velocityKey = 'risk:vel:' . $action . ':' . KeyHash::of($keys->ip);
        $store->windowAdd($velocityKey, $now, 2 * self::MINUTE_MS, 200);
        $distinct = static function (string $dimension, ?string $id) use ($store, $keys): int {
            if ($id === null) {
                return 0;
            }
            $key = 'risk:distinct:' . $dimension . ':' . KeyHash::of($id);

            return $keys->subject === null
                ? $store->distinctCount($key)
                : $store->distinctAdd($key, KeyHash::of($keys->subject), self::DAY_SECONDS, self::DISTINCT_CAP);
        };
        $devicesKey = $keys->account === null ? null : 'risk:devices:' . KeyHash::of($keys->account);

        $accountFailures15m = $count('acct', $keys->account, $now - self::WINDOW_15M_MS);
        $accountFailures24h = $count('acct', $keys->account, $now - self::WINDOW_24H_MS);
        $ipFailures15m = $count('ip', $keys->ip, $now - self::WINDOW_15M_MS);
        $ipFailures24h = $count('ip', $keys->ip, $now - self::WINDOW_24H_MS);
        $ipPrefixFailures15m = $count('prefix', IpPrefix::of($keys->ip), $now - self::WINDOW_15M_MS);
        $deviceFailures15m = $count('dev', $device, $now - self::WINDOW_15M_MS);
        $ipVelocity1m = $store->windowCount($velocityKey, $now - self::MINUTE_MS);
        $distinctSubjectsPerIp = $distinct('ip', $keys->ip);
        $distinctSubjectsPerDevice = $distinct('dev', $device);
        $deviceCount = $devicesKey === null ? 0 : $store->distinctCount($devicesKey);
        $deviceKnown = $devicesKey !== null && $device !== null && $store->distinctHas($devicesKey, KeyHash::of($device));
        $buckets = [];
        for ($index = 0; $index < (int) $this->config->attackMode->windowMinutes; ++$index) {
            $buckets[] = $store->get($this->clusterKey($now - $index * self::MINUTE_MS));
        }
        $cluster = $this->sumCluster($buckets);

        return new RiskSnapshot(
            $accountFailures15m,
            $accountFailures24h,
            $ipFailures15m,
            $ipFailures24h,
            $ipPrefixFailures15m,
            $deviceFailures15m,
            $ipVelocity1m,
            $distinctSubjectsPerIp,
            $distinctSubjectsPerDevice,
            $cluster,
            $deviceCount > 0,
            $deviceKnown,
        );
    }

    /**
     * Failures of the deployment in the attack window. A bucket that is not a finite non-negative
     * number is corrupted (it can only come from outside this library): it counts as zero and is
     * reported, so one bad bucket never disables attack mode.
     *
     * @param list<string|null> $items
     */
    private function sumCluster(array $items): int|float
    {
        $total = 0;
        foreach ($items as $item) {
            if ($item === null) {
                continue;
            }
            $trimmed = trim($item);
            $value = $trimmed === '' ? 0 : (is_numeric($trimmed) ? $trimmed + 0 : null);
            if ($value !== null && is_finite((float) $value) && $value >= 0) {
                $total += $value;
            } else {
                $this->report(new RuntimeException('corrupted cluster failure counter'));
            }
        }

        return $total;
    }

    private function report(Throwable $error): void
    {
        if ($this->onError !== null) {
            ($this->onError)($error);
        }
    }
}
