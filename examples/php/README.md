# Kelid + PHP example

Plain PHP on the built-in server: no framework, no CDN. It shows the same flows as
[`examples/express`](../express) with the PHP library [`tejaratshayan/kelid`](../../packages/kelid-php):

- `POST /kelid/challenge`: issues challenges through `ChallengeEndpoint` and `PlainHttp`, rate limited per address, network and device by the gate.
- `POST /login`: risk based (`GateGuard`); repeated failures raise the level (proof of work, box, puzzle).
- `POST /contact`: the plain check, `Kelid::verify` only, no risk engine.
- `POST /comment`: `minLevel: Level::Checkbox`, everybody gets at least the "I'm not a robot" box.
- `POST /send-sms`: a costly action: always a puzzle, one solved puzzle covers 3 sends.
- `POST /login/otp`: the out-of-band pass for people who cannot solve a puzzle (WCAG 2.2 SC 3.3.8); it calls `Gate::passOutOfBand` only after the (demo) code check succeeded.

The page (`public/index.html`) loads the `<kelid-captcha>` element from `/kelid.min.js`, which the router
serves from the monorepo build `packages/web/dist/kelid.min.js` (no CDN).

## Run

```sh
npm ci && npm run build        # at the repository root: builds the web element bundle
cd examples/php
APP_ENV=dev ./server.sh        # http://127.0.0.1:8787  (PORT=9000 to change it)
```

`composer start` is the same. Requirements: PHP 8.2+ with `pdo_sqlite`. Inside the monorepo no
`composer install` is needed (the router falls back to the package's own autoloader); outside it,
`composer install` uses the path repository to `../../packages/kelid-php`.

- **Secret.** `KELID_SECRET` (16+ random characters) from the environment. An obviously fake secret
  is used only with `APP_ENV=dev`; anything else refuses to start without a real one.
- **Store.** A MemoryStore is useless here: every request of `php -S` (and of PHP-FPM) starts with an
  empty memory, so a challenge could never be verified. The example keeps the state in a SQLite file
  (`var/kelid.sqlite`, override with `KELID_DB`) through `PdoStore`, with WAL, and creates the table
  with `PdoStore::migrate()`. For several servers use Redis or PostgreSQL (see
  `packages/kelid-php/docs/stores.md`).
- **Concurrency.** The built-in server is single threaded; `server.sh` starts it with
  `PHP_CLI_SERVER_WORKERS=4` (not available on Windows) so that parallel requests are served. A
  puzzle takes a noticeable amount of CPU to draw; read "Performance and deployment" in the package README.
- **Proxies.** `X-Forwarded-For` is ignored (`trustProxy: false`). Behind your own proxy that
  overwrites the header, set `trustProxy: true` in `app/bootstrap.php`.

Headless browsers are scored as automation by the risk gate and may be asked for a puzzle at once;
that is intended.

## Try it

User `alice`, password `correct horse`. A wrong password a few times asks for a proof of work, a box,
then a puzzle. "Post a comment" asks at least for the box, "Send an SMS" always for a puzzle.

## End-to-end test

`npx playwright test --project=php` (repository root) starts this server with `KELID_E2E=1` and
drives the real web element in Chromium: it drags the slider piece, taps the odd one out and turns the
picture upright with the keyboard, and the PHP server accepts the answers. With `KELID_E2E=1` the
router adds `GET /__e2e/answer?id=` (the stored answer of a challenge, for private and loopback
clients only) and reads the puzzle type from the cookie `kelid-e2e-type`: a test seam, never enable it
in production. On a machine without PHP set `KELID_E2E_PHP=docker` to run the server in the
`kelid-php-dev` image.
