#!/bin/sh
# Starts the example with PHP's built-in server. Every request goes through public/index.php.
#
#   APP_ENV=dev ./server.sh              # demo secret, http://127.0.0.1:8787
#   KELID_SECRET=... PORT=9000 ./server.sh
#
# PHP_CLI_SERVER_WORKERS lets the built-in server answer several requests at once (a puzzle
# request takes a few dozen milliseconds of CPU); it needs PHP 7.4+ on a platform with fork().
set -eu
cd "$(dirname "$0")"
PORT="${PORT:-8787}"
HOST="${HOST:-127.0.0.1}"
PHP_CLI_SERVER_WORKERS="${PHP_CLI_SERVER_WORKERS:-4}"
export PHP_CLI_SERVER_WORKERS
exec php -S "${HOST}:${PORT}" -t public public/index.php
