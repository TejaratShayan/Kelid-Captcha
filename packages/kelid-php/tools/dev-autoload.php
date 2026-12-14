<?php

declare(strict_types=1);

// Minimal PSR-4 autoloader for ad-hoc tools when vendor/ is absent (composer install is the norm).
spl_autoload_register(static function (string $class): void {
    foreach (['TejaratShayan\\Kelid\\Tests\\' => __DIR__ . '/../tests/', 'TejaratShayan\\Kelid\\' => __DIR__ . '/../src/'] as $prefix => $dir) {
        if (str_starts_with($class, $prefix)) {
            $file = $dir . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
            if (is_file($file)) {
                require $file;
            }
            return;
        }
    }
});
