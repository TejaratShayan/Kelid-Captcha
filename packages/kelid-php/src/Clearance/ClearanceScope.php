<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Clearance;

/** Who a clearance belongs to. `deviceId` is required in practice: without a device there is no clearance. */
final readonly class ClearanceScope
{
    /**
     * @param string|null $subject the username / phone number the action is about, when it has one (part of the key)
     * @param string|null $account the account failures are counted against (not part of the key)
     */
    public function __construct(
        public string $action,
        public string $ip,
        public ?string $deviceId,
        public ?string $subject = null,
        public ?string $account = null,
    ) {}
}
