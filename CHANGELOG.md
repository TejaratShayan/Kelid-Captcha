# Changelog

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
