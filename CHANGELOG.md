# Changelog

## Unreleased

- New package `packages/kelid-go` (module `github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go`,
  Go 1.25+): the Go port of the server library, a drop-in backend for the unchanged
  `<kelid-captcha>` element. All eleven puzzle types draw byte-identical pictures to the Node
  library (every shared puzzle vector), and the motion check, proof of work, single-use HMAC
  challenges, risk scoring, rate limits, solve clearance, the gate and the HTTP endpoint pass every
  shared risk, gate, kelid and PHP-issued vector. Stores: memory and PostgreSQL (`pgx`). Picture
  parity is verified on amd64.

Bug fixes in `@tejaratshayan/kelid` and the `<kelid-captcha>` element.

- Fixed: the memory store evicted by oldest insertion, so long-lived hot keys (`risk:fail:*`,
  `rl:*`) went first, and once full every write swept the whole map (about 2 ms per write at 100k
  keys). It now evicts the least recently written key from the head in O(1) (every write moves its
  key to the back, as in the PHP store) and sweeps expired entries on an amortised schedule.
- Fixed: with `trustProxy`, the right-most `X-Forwarded-For` entry was used verbatim, so
  `1.2.3.4:51234`, `[::1]:80` or junk became the client key and limits never accumulated. The port
  and brackets are stripped, the result must be an IP address (else the connection address is
  used), as in PHP `ClientIp`. One helper (`forwardedClientIp`) serves the Express, Fastify and Web
  adapters.
- Fixed: `kelidGate({ recordOutcome: true })` reported `success` for every status except
  401/403/422, so a 400/404/409/429/5xx answer to bad credentials wiped the account's failure
  history and trusted the device. Now 2xx/3xx is success, 401/403/422 is failure, anything else
  reports nothing.
- Fixed (web): when loading the accessible challenge failed (429, or 400 when disabled), the
  element stayed in accessible mode and Retry failed the same way. It now returns to the mode the
  user came from and announces the error.
- Fixed: a trace check with a minimum-samples limit set to 0 threw on an empty trace; it returns
  `too-few-samples`.
- Fixed: a pool worker that errored or exited stayed in the pool and later jobs never resolved. The
  dead worker is replaced (a bounded number of times, then generation falls back to the main
  thread) and its slot released.
- Fixed: `createKelid` rejects a negative, `NaN` or infinite `minSolveMs` (as PHP does for
  negative values).
- Docs: `consumeAll` is not atomic across rules; rules before the refusing one have counted the
  event.

## 0.2.1 (2026-12-14)

Security and bug-fix release of `@tejaratshayan/kelid` (the web element is unchanged and released
in lockstep), plus the new PHP port.

- New package `packages/kelid-php` (Composer: `tejaratshayan/kelid`, PHP 8.2+): the PHP port of the
  server library, a drop-in backend for the unchanged `<kelid-captcha>` element. All eleven puzzle
  types, HMAC-protected single-use challenges, proof of work, motion check, the checkbox level, rate
  limiting, risk scoring, clearance with the costly-action budget and the out-of-band pass, with
  stores for Redis/Valkey (phpredis, Predis), PostgreSQL, MySQL/MariaDB and SQLite (PDO) and memory.
  Framework-free HTTP helpers plus PSR-7 / PSR-15 classes; Laravel guide included.
- PHP parity: golden vectors generated from the Node library (`tools/vectors-*.mjs`, freshness check
  `tools/check-fixtures-fresh.mjs`), challenges verify in both directions, drawing is pixel-identical
  where Node is deterministic. Not ported on purpose: the worker pool and queue (a PHP request draws
  synchronously).
- Example `examples/php` (built-in server, SQLite store, risk login, checkbox, costly action,
  out-of-band pass) and a Playwright `php` project that solves slider, odd and rotate puzzles through
  the real element against it.
- CI: a `php` job (PHP 8.2, 8.3, 8.4 with PostgreSQL, MySQL and Redis services) and a `php-e2e` job.
  Publishing to Packagist is manual and not automated.
- Security: a stored challenge record whose `level` is an inherited object key (`constructor`,
  `__proto__`) is refused as tampered instead of being compared as `undefined`; a stored record that
  parses to `null` or a non-object is refused like any corrupted record instead of throwing.
- Fixed: the costly-action budget of a clearance is keyed by a unique grant generation (an atomic
  counter next to the clearance record), not the grant time in milliseconds, so two grants in the
  same millisecond no longer share a budget. Records written before this change keep working.
- Fixed: a non-numeric cluster failure counter in the store no longer turns the attack-window sum
  into `NaN` and silently disables attack mode; it counts as zero and goes to `onError`.
- Fixed: misleading comments in the `odd` and `gobang` puzzle generators. The PHP port mirrors all of this.

## 0.2.0 (2026-12-13)

First release on npm, as `@tejaratshayan/kelid` and `@tejaratshayan/kelid-web` (formerly `kelid`
and `@kelid/web`), published from GitHub Actions with provenance.

Security hardening after a full review (puzzles, trace check, gate, web client).

- Breaking: `kelidWeb` and `kelidWebGate` require `ip` or `trustProxy: true` (a fetch `Request`
  has no client address; before, every client shared the bucket `unknown`).
- Breaking: `scale` is no longer in the default `types` (`DEFAULT_KELID_TYPES`); its one-number
  answer is guessed about 10% of the time.
- Risk: `webdriver` and `untrusted` signals weigh 60 (puzzle level on their own).
- Gate: the accessible challenge is always rate limited (5 per 15 min per address and device) and
  costs 4x proof of work; adaptive proof of work grows with per-client failures, capped at
  `ADAPTIVE_POW_MAX`; account keys are NFKC-normalised for failure counting.
- Trace check: non-finite and oversized traces rejected; key traces must step plausibly and end on
  the claimed angle or scale; replay detection covers keyboard traces.
- Puzzles: tighter rotate, ring and scale tolerances; keypath and gobang no longer leak the answer
  through colour or stacking order.
- Checkbox: a progress ring and percentage (localized digits, visual only) show the proof of
  work while it runs, filling over at least 0.9 s so a fast proof does not flicker (never ahead of
  the real progress, never blocking a click, no sweep with reduced motion); `solvePow` takes an
  optional `onProgress` callback.
- Accessible challenge: the prompt is always English (it is read aloud; Persian had no voice on
  most systems) and shown left to right with `lang="en"`; Persian and Arabic digits in answers
  are still accepted.
- Checkbox: the pointer approach is recorded on the whole page (last 2 s, relative to the box,
  within the coordinates the server accepts), not only over the widget, and the default
  `minElapsedMs` is 400 ms. Before, a quick, natural click from just outside the widget was
  always escalated to a puzzle.
- Web: after solving, the widget says the answer was sent instead of "Verified"; it shows
  "Verified" only after `element.confirm()`, called when your server accepted the solution (before,
  a wrong answer briefly showed "Verified" and was then refused).
- Web: validated challenge responses, CSP-safe constructable stylesheets, more automation probes,
  `isTrusted` on more events, proof-of-work deadline scales with difficulty.
- Checkbox level (opt-in, `createKelid({ checkbox: true })`): an "I'm not a robot" box between `pow`
  and `captcha` (risk score 45 to 59, `risk.config.checkbox`), also via `minLevel: 'checkbox'`.
  One-time HMAC-bound challenge with proof of work; the answer carries input type, click, box size,
  view time and the pointer approach, all validated strictly. Doubtful answers (too fast, synthetic
  approach, another network or user agent, untrusted signal, keyboard or touch at elevated risk)
  escalate to a puzzle (`challenge_required`, `level: 'captcha'`, no reason) instead of failing; at
  most 3 escalations per device and address in 15 minutes. A checkbox proof never grants a clearance.
- Gate: `passOutOfBand` for people who cannot solve puzzles (call only after your own SMS or e-mail
  verification; single-use pass, 3 per hour per account and address).
- Web: `<kelid-captcha level="checkbox">` (accessible `role="checkbox"`, localized in every locale),
  `escalate()` to move the same element on to a puzzle, `isCheckbox`, validated checkbox challenges.
- Kelid verdicts have a third reason, `escalate`; `KelidInput` gains `touch`; `RequestInfo` takes
  an optional `userAgent`; `RiskLevel` gains `checkbox`.

## 0.1.0

First release.

- `kelid`: six raster puzzle types (slider, rotate, icons, swap, pair, shadow) drawn on the server
  with no runtime dependencies; HMAC-protected single-use challenges; ALTCHA-style SHA-256 proof of
  work; motion (trace) check with tunable limits; `expired` and `invalid` verdict reasons; a
  per-deployment `styleSecret` that perturbs the picture style within human-friendly bounds.
- Stores: `memoryStore()` and `redisStore(client)` (ioredis, node-redis, Valkey; `GETDEL` with a Lua
  fallback; atomic counters, sliding windows and distinct sets).
- Layer 4: `createRateLimiter` (sliding window), `createRisk` (adaptive scoring: `allow`, `pow`,
  `captcha`, `block`; fail safe on store errors), `createClearance` (with a costly-action budget) and
  `createGate` (rate-limited challenge issuance, enforcement, outcome recording).
- HTTP helpers: `handleChallengeRequest`, `kelidExpress`, `kelidGate`, `kelidFastify`,
  `kelidFastifyGate`.
- `@kelid/web`: the `<kelid-captcha>` custom element (Shadow DOM, light/dark/auto theme through CSS
  custom properties, RTL, Persian and English texts, pointer, touch and keyboard paths for every
  puzzle, inline Web Worker proof of work, automatic refresh before expiry), a single-file bundle and
  a headless client.
- Examples: Express and plain HTML.
