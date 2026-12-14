<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\RateLimit;

use TejaratShayan\Kelid\Http\IpPrefix;

/** Which dimensions of a request a limit can be keyed on. */
final readonly class RequestKeys
{
    public function __construct(
        public ?string $ip = null,
        public ?string $device = null,
        public ?string $account = null,
    ) {}

    /**
     * `ip`, its /24 (IPv4) or /48 (IPv6) prefix, the device and the account as separate keys (only
     * the dimensions that are present).
     *
     * @return array{ip?: string, ipPrefix?: string, device?: string, account?: string}
     */
    public function dimensionKeys(): array
    {
        $out = [];
        if ($this->ip !== null) {
            $out['ip'] = $this->ip;
            $out['ipPrefix'] = IpPrefix::of($this->ip);
        }
        if ($this->device !== null) {
            $out['device'] = $this->device;
        }
        if ($this->account !== null) {
            $out['account'] = $this->account;
        }

        return $out;
    }
}
