# Changelog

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
