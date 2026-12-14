<?php

declare(strict_types=1);

// Usage: php tools/puzzle-dump.php <type> <seed> [default|derived] [locale] [--png out.png]
// Mirror of tools/puzzle-dump.mjs: prints the seeded puzzle with the image hashes.
require __DIR__ . '/dev-autoload.php';

use TejaratShayan\Kelid\Challenge\JsonCodec;
use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Tests\Support\SeededRng;

$args = array_slice($argv, 1);
$png = null;
if (($at = array_search('--png', $args, true)) !== false) {
    $png = $args[$at + 1];
    array_splice($args, $at, 2);
}
[$type, $seed] = $args;
$styleName = $args[2] ?? 'default';
$locale = $args[3] ?? 'en';
$style = $styleName === 'derived' ? Style::derive('fixed-test-style-secret-0123456789') : Style::default();
$rng = new SeededRng((int) $seed, $style);
$class = 'TejaratShayan\\Kelid\\Puzzle\\Types\\' . ucfirst($type);
$out = $type === 'icons' ? $class::generate($rng, $locale) : $class::generate($rng);
if ($png !== null) {
    file_put_contents($png, $out->image);
}
$sha = static fn(?string $b): ?string => $b === null ? null : hash('sha256', $b);
$dump = ['type' => $out->type->value, 'image' => $sha($out->image)];
if ($out->piece !== null) {
    $dump['piece'] = $sha($out->piece);
}
$dump['width'] = $out->width;
$dump['height'] = $out->height;
foreach (['pieceWidth', 'pieceHeight', 'decoys', 'count', 'columns', 'rows'] as $key) {
    if ($out->{$key} !== null) {
        $dump[$key] = $out->{$key};
    }
}
$dump['answer'] = $out->answer;
echo JsonCodec::encode($dump), "\n";
