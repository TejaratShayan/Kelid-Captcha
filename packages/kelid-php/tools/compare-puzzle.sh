#!/bin/bash
# Usage (from packages/kelid-php, needs the `dphp` docker wrapper or a local php): tools/compare-puzzle.sh <type> <seed> [default|derived] [locale]
# Compares the Node reference puzzle with the PHP port (answer, sizes and image hashes).
set -e
PHP=${PHP:-php}
tmp=.tmp/cmp; mkdir -p "$tmp"
node tools/puzzle-dump.mjs "$@" --png "$tmp/node.png" > "$tmp/node.json"
$PHP tools/puzzle-dump.php "$@" --png "$tmp/php.png" > "$tmp/php.json"
node tools/diff-json.mjs "$tmp/node.json" "$tmp/php.json"
