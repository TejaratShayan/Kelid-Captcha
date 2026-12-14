<?php

declare(strict_types=1);

// Usage: php [-d opcache.enable_cli=1 -d opcache.jit=tracing -d opcache.jit_buffer_size=64M] tools/bench-puzzles.php [rounds]
// Prints the mean generation time (ms) of every puzzle type over a few seeds (default style).
require __DIR__ . '/dev-autoload.php';

use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Puzzle\Types\Icons;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

$rounds = (int) ($argv[1] ?? 3);
$types = ['slider', 'rotate', 'swap', 'pair', 'shadow', 'ring', 'gobang', 'odd', 'scale', 'keypath', 'icons'];
$style = Style::default();
$total = 0.0;
foreach ($types as $type) {
    $class = 'TejaratShayan\\Kelid\\Puzzle\\Types\\' . ucfirst($type);
    $class::generate(new SeededRng(99, $style)); // warm-up (autoload, opcache)
    $start = hrtime(true);
    for ($seed = 1; $seed <= $rounds; ++$seed) {
        $rng = new SeededRng($seed, $style);
        $type === 'icons' ? Icons::generate($rng, 'en') : $class::generate($rng);
    }
    $ms = (hrtime(true) - $start) / 1e6 / $rounds;
    $total += $ms;
    printf("%-8s %7.0f ms\n", $type, $ms);
}
printf("%-8s %7.0f ms (mean %0.0f)\n", 'total', $total, $total / count($types));
