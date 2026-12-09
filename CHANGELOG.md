# Changelog

## Unreleased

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
- Web: validated challenge responses, CSP-safe constructable stylesheets, more automation probes,
  `isTrusted` on more events, proof-of-work deadline scales with difficulty.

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
