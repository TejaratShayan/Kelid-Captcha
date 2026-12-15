<p align="center">
  <img src="docs/images/kelid-icon.png" alt="Kelid icon" width="88" />
</p>

<h1 align="center">Kelid</h1>

<p align="center">
  <strong>A self-hosted puzzle captcha for Node.js and PHP, with a framework-agnostic web component.</strong>
</p>

<p align="center">
  <a href="https://github.com/TejaratShayan/Kelid-Captcha/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/TejaratShayan/Kelid-Captcha/ci.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI" alt="CI status" /></a>
  <a href="https://tejaratshayan.github.io/Kelid-Captcha/"><img src="https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-11803f?style=flat-square&logo=githubpages&logoColor=white" alt="Live Demo" /></a>
  <a href="https://github.com/TejaratShayan/Kelid-Captcha/stargazers"><img src="https://img.shields.io/github/stars/TejaratShayan/Kelid-Captcha?style=flat-square&logo=github&color=2457d6" alt="GitHub stars" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/TejaratShayan/Kelid-Captcha?style=flat-square&color=11803f" alt="MIT License" /></a>
  <a href="https://github.com/TejaratShayan/Kelid-Captcha/commits/main"><img src="https://img.shields.io/github/last-commit/TejaratShayan/Kelid-Captcha?style=flat-square&color=2457d6" alt="Last commit" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/TypeScript-ESM-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript ESM" />
  <img src="https://img.shields.io/badge/dependencies-0-11803f?style=flat-square" alt="Zero runtime dependencies" />
  <img src="https://img.shields.io/badge/%40tejaratshayan%2Fkelid--web-~58%20KB%20core-2457d6?style=flat-square" alt="@tejaratshayan/kelid-web core bundle size ~58 KB" />
  <img src="https://img.shields.io/badge/coverage-92%25-11803f?style=flat-square" alt="Code coverage 92%" />
  <img src="https://img.shields.io/badge/i18n-9%20locales%20%2B%20RTL-5b6372?style=flat-square" alt="9 built-in locales including RTL" />
</p>

![Kelid widget showcase — Light theme slider, Dark theme rotate, and Persian RTL icons](docs/images/showcase.png)

Kelid (Persian `کلید`, "key") draws its puzzles itself, checks them on your server, and sends no data
to any third party. It is four layers of defence in one small package: a **puzzle**, a
**proof of work**, a **motion check** and, optionally, **rate limiting** and **adaptive risk
scoring** that decide when a user has to solve anything at all.

<div dir="rtl">

**کلید** یک کپچای پازلی و خودمیزبان برای Node.js است. پازل‌ها روی سرور خودتان ساخته و بررسی می‌شوند،
هیچ داده‌ای به سرویس خارجی نمی‌رود و فقط یک وب‌کامپوننت (`<kelid-captcha>`) به صفحه‌ی شما اضافه می‌شود.
علاوه بر پازل، اثبات کار (proof of work)، بررسی حرکت ماوس/انگشت، محدودسازی نرخ و امتیازدهی ریسک هم
دارد تا کاربر عادی تقریباً هیچ‌وقت پازلی نبیند و رباتِ مشکوک زود متوقف شود. متن‌های رابط به فارسی و
انگلیسی آماده است و چیدمان راست‌به‌چپ پشتیبانی می‌شود.

</div>

- Zero runtime dependencies on the server (Node 20+, ESM, full TypeScript types).
- **PHP too**: [`packages/kelid-php`](packages/kelid-php) (`composer require tejaratshayan/kelid`, PHP 8.2+) is the same server for PHP and Laravel, Symfony, Slim or plain PHP, with the same wire format, so the unchanged `<kelid-captcha>` element works with either backend.
- **Eleven** puzzle types drawn as raster PNGs on the server across **18 procedural scene families**, **8 upright rotate scenes**, and **40 distinct icon glyphs**: `slider`, `rotate`, `icons`, `swap`, `pair`, `shadow`, `ring`, `gobang`, `odd`, `scale`, `keypath`.
- Single use, atomic: a challenge can be redeemed once, even under parallel requests.
- Proof of work in an inline Web Worker, a motion check, a per-deployment look, risk-based escalation.
- Pointer, touch, keyboard and screen-reader paths for every puzzle; Persian and English; RTL.

```
packages/kelid     the server library          npm: @tejaratshayan/kelid
packages/kelid-php the server library, PHP    composer: tejaratshayan/kelid
packages/web       the <kelid-captcha> element npm: @tejaratshayan/kelid-web
examples/express   Express server + page: risk login, checkbox, costly action, out-of-band pass
examples/nestjs    NestJS service, guard & controller (checkbox route)
examples/hono      Hono / Next.js App Router (Web Standard Fetch API, `trustProxy`, checkbox route)
examples/react     React + TypeScript wrapper component (checkbox and `escalate()` snippet)
examples/vanilla   node:http server + plain HTML with the checkbox and escalation
examples/php       PHP built-in server + SQLite store: risk login, checkbox, costly action, out-of-band pass
demo/              Interactive GitHub Pages playground (all puzzles, checkbox with simulated escalation)
```

## Contents

[Puzzles](#puzzles) · [Layers of defence](#layers-of-defence) · [Security model and limits](#security-model-and-limitations) · [Install](#install) · [Quick start: server](#quick-start-server) · [Quick start: browser](#quick-start-browser) · [Verifying in your own route](#verifying-in-your-own-route) · [Wiring all layers](#wiring-all-layers-together) · [Express and Fastify](#express-and-fastify) · [Stores](#store-adapters) · [Configuration](#configuration) · [Rate limiting](#rate-limiting) · [Risk scoring](#risk-scoring) · [Clearance](#clearance-and-the-costly-action-budget) · [Checkbox](#the-im-not-a-robot-checkbox-level) · [Theming](#theming) · [i18n](#internationalisation) · [Accessibility](#accessibility) · [Browser support](#browser-support) · [Performance](#performance) · [FAQ](#faq) · [License](#license)

## Puzzles

All eleven puzzle types are drawn as raster PNGs directly on your server with no external dependencies, rendered inside `<kelid-captcha>` in light, dark, and RTL modes. The newest five (`ring`, `gobang`, `odd`, `scale`, `keypath`) are shown below the animated originals:

|                    `slider` (Light)                     |                         `rotate` (Dark)                          |                          `icons` (Persian RTL)                          |
| :-----------------------------------------------------: | :--------------------------------------------------------------: | :---------------------------------------------------------------------: |
| ![Slider puzzle animation](docs/images/demo-slider.gif) |     ![Rotate puzzle animation](docs/images/demo-rotate.gif)      | ![Icons puzzle animation in Persian RTL](docs/images/demo-icons-fa.gif) |
| Drag the piece from the tray onto the one matching hole | Turn the circular scene upright by dragging or using the buttons |        Tap the shapes in the exact order shown in the top strip         |

|                   `swap` (Light)                    |                    `pair` (Dark)                    |                    `shadow` (Light)                     |
| :-------------------------------------------------: | :-------------------------------------------------: | :-----------------------------------------------------: |
| ![Swap puzzle animation](docs/images/demo-swap.gif) | ![Pair puzzle animation](docs/images/demo-pair.gif) | ![Shadow puzzle animation](docs/images/demo-shadow.gif) |
|    Tap or drag the two tiles that traded places     |   Find the two identical shapes in the same pose    |    Drag the matching object onto the dark silhouette    |

| Type      | What the user does                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------ |
| `ring`    | Turn the inner disc until its picture lines up seamlessly with the outer ring.                         |
| `gobang`  | Move the matching piece onto the empty square to complete a line of three identical shapes.            |
| `odd`     | Tap the one shape that differs from all the others.                                                    |
| `scale`   | Resize the shape with a slider (or `-` / `+`) until it exactly fits the dark silhouette. Opt-in only.  |
| `keypath` | Follow the curved path from the golden key to the shield at its far end (drag, two taps, or the keys). |

## Layers of defence

No single check stops a motivated attacker. Kelid ships four layers and lets you use them together,
so each one covers the others' gaps:

| Layer                    | What it stops                                                          | Where                                                 |
| ------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------- |
| 1. **Puzzle**            | Scripts that cannot read a picture; blind guessing                     | `createKelid`, `<kelid-captcha>`                      |
| 2. **Proof of work**     | Cheap high-volume floods (each challenge costs CPU time on the client) | `createKelid` (on by default), solved in a Web Worker |
| 3. **Motion check**      | Answers posted without a believable pointer or key trace               | `createKelid` (on by default, tunable)                |
| 4. **Rate limit + risk** | Harvesting puzzles, credential stuffing, floods; decides _when_ to ask | `createRateLimiter`, `createRisk`, `createGate`       |

How they interact, in one request:

1. The browser asks for a challenge. The **rate limiter** (per IP, per /24 or /48 network, per device)
   refuses puzzle harvesting before any drawing happens.
2. Your route calls the **gate**. The **risk engine** scores the attempt from failure counters of the
   account, address, network and device, request velocity, the number of distinct accounts tried, and
   client signals (webdriver, form filled too fast, no JS, automation user agent, new device).
3. The score becomes a level: `allow`, `pow` (invisible proof of work only), `captcha` (puzzle plus
   proof of work) or `block` (429 with `Retry-After`). With the opt-in
   [checkbox level](#the-im-not-a-robot-checkbox-level) a band between `pow` and `captcha` asks for
   an "I'm not a robot" box instead.
4. For `pow` and `captcha` the gate accepts the request only with a valid solution: the puzzle is
   judged, the proof of work and the **motion check** are verified, and the challenge is consumed
   atomically.
5. A solved puzzle can be remembered as a **clearance** for a while, so a normal user is not asked on
   every attempt, but it ends as soon as something suspicious happens, and it covers only a limited
   number of costly actions (an SMS, an email).
6. You report the outcome (`success` / `failure`). Failures raise the next score; a success forgets the
   account's failures and trusts the device.

A normal user who types the password correctly never sees a puzzle. One typo costs nothing. Several
failures ask for a puzzle. A script is stopped early. See [Wiring all layers together](#wiring-all-layers-together).

## Security model and limitations

Honest summary: **Kelid slows bots down and makes them expensive. It does not stop a determined
attacker.** Use it as one part of a defence, not as the whole.

What it does:

- The answer never leaves the server. The browser receives only pictures (PNG data URLs); coordinates
  have no meaning without the picture. The answer is stored server-side, protected by an HMAC with
  your secret, and a challenge is bound to its action and, optionally, to a device or address.
- A challenge is **single use**: verification consumes it with an atomic `GETDEL`, so of any number of
  parallel submissions exactly one can succeed, and a wrong answer burns the challenge (no guessing on
  one challenge).
- Pictures are randomised from the OS CSPRNG (layout, colours, shapes, decoys, scene family), drawn
  fresh for every challenge, with grain, dithering and decoys that match the real target in shading.
- A failed check never says which part failed. The only reasons a client may learn are `expired` (never
  judged: gone, used, or issued for another action or binding) and `invalid` (judged and failed).

Odds of a **blind** answer per attempt (assuming nothing about the picture):

| Puzzle   | Picture | Blind odds                                                                                 |
| -------- | ------- | ------------------------------------------------------------------------------------------ |
| `rotate` | 192x192 | about 5.6% (a 20 degree window out of 360)                                                 |
| `slider` | 360x200 | about 0.2% with a random drop; 1 in 3 or 4 once a solver finds the 3-4 holes and picks one |
| `swap`   | 360x216 | 1 in 105 (two tiles out of 15, order free; the grid is public)                             |
| `pair`   | 360x240 | 1 in 36 once the nine shapes are found; about 0.03% with random points                     |
| `shadow` | 360x250 | 1 in 8 once the objects and the silhouette are found; about 0.03% with random points       |
| `icons`  | 340x210 | about 0.5% once the icons are located (3 of 7 in order); millionths with random taps       |

Every wrong answer burns the challenge and counts as a failure in the risk engine, which bounds a
guesser, but a puzzle on its own is not enough against a patient attacker. That is why the other layers
exist and why you should use them.

What it does **not** protect against:

- **Human captcha farms.** A person solves the puzzle for the attacker. Only risk scoring (volume,
  accounts per address, velocity) and rate limits slow this down.
- **A vision model** driving a synthetic but human-like trace. The motion check is a heuristic: it
  rejects scripted, constant-speed, instant, straight-line or off-target traces, but a replayed or
  generated human-like trace passes.
- **Compromised client devices** (real users' browsers running malware) and **stolen sessions**.
- Anything that is not a form submission it was asked to guard (it is not a WAF).
- The **proof of work** is not a security boundary: it adds a small, bounded cost (default about 0.3 to
  1 s on a mid-range phone) to scripted floods.

Why pair it with rate limiting and risk scoring: a puzzle with a fixed price per attempt can be solved
by a farm or a model at some cost per solve. Rate limits cap how many puzzles can be harvested and how
many answers can be tried; risk scoring makes the honest majority's path frictionless while the price
rises for everyone who looks like an attack. Kelid's gate does both, with a shared store.

### Per-deployment style secret

The generator is open source, so anyone can generate unlimited training samples with the default look.
To make a model trained on those samples less transferable to your site, Kelid perturbs the **style
space** of the pictures per installation with a `styleSecret` (default: derived from `secret` with HKDF,
never equal to it). It deterministically shifts the palette distribution (hue rotation and skew,
saturation and lightness ranges, spread), the mix of scene families, the amount of grain, clouds and
crossing lines, the dithering pattern phase, glyph colours and outline/shadow style, which glyphs of
the set are never drawn, and how far decoys deviate from the true shape. Everything stays inside fixed
human-friendly bounds (see `STYLE_BOUNDS`), so puzzles are as readable as before.

This is honest, modest hardening: it **raises the cost** of an attacker who trains on locally generated
samples (their data no longer matches your distribution) and costs you nothing at runtime. It does
**not** make a vision model impossible: a model fine-tuned on a few hundred real challenges collected
from your site will still work. Pair it with the motion check, proof of work, rate limiting and risk
scoring. Keep the style secret private, and rotate it (set a new `styleSecret`) if you suspect leakage;
rotating changes only the look.

### Customising or overriding puzzle generation (`@tejaratshayan/kelid/puzzle`)

Projects can easily customise puzzle visuals, inject branded background scenes, offload drawing to `worker_threads`, or replace any puzzle type's renderer while keeping Kelid's PoW, motion check, single-use store, and risk engine intact:

```js
import { createKelid, memoryStore } from '@tejaratshayan/kelid';
import { drawPolygons, encodeIndexedPng, Raster, snapToPalette } from '@tejaratshayan/kelid/puzzle';

const kelid = createKelid({
  secret: process.env.KELID_SECRET,
  store: memoryStore(),
  generator: {
    // 1. Optional worker_threads pool to keep the main event loop responsive under load:
    workers: 2,
    // 2. Override parts of the derived style profile:
    styleOverrides: { grain: [4, 8], hueShift: 210 },
    // 3. Add (or replace) background painters across all puzzles:
    painters: [
      (raster, _rng, palette) => {
        raster.linearGradient(palette[0], palette[1], 0.6);
      },
    ],
    // replacePainters: true, // uncomment to use only your custom painters
    // 4. Override any single puzzle type's renderer:
    // renderers: { rotate: (rng, locale) => myCustomRotate(rng, locale) },
  },
});
```

Call `await kelid.close()` on graceful shutdown when using `workers > 0`.

## Install

```sh
npm install @tejaratshayan/kelid       # server, Node 20+
npm install @tejaratshayan/kelid-web   # browser element (or load the single-file bundle, see below)
composer require tejaratshayan/kelid   # the same server for PHP 8.2+, see packages/kelid-php
```

Redis or Valkey is optional (`npm install ioredis` or `redis`) and needed only when you run more than
one instance.

PHP backend: [`packages/kelid-php`](packages/kelid-php/README.md) has its own README (English and
Persian) with Laravel, PSR-15 and plain PHP guides, store adapters (Redis, PostgreSQL, MySQL, SQLite) and
the parity statement with the Node library; [`examples/php`](examples/php) is a runnable program.

## Quick start: server

```js
import { createKelid, memoryStore } from '@tejaratshayan/kelid';

const kelid = createKelid({
  secret: process.env.KELID_SECRET, // 16+ characters, keep private
  store: memoryStore(), // single process only: use redisStore(client) for several
});

const challenge = await kelid.challenge({ action: 'contact', bindTo: deviceOrIp }); // send to the browser
const verdict = await kelid.verify(req.body.kelid, { action: 'contact', bindTo: deviceOrIp });
if (!verdict.ok) return res.status(403).json({ reason: verdict.reason }); // 'expired' | 'invalid'
```

Public API of `createKelid({ secret, store, ttlSeconds = 120, types?, locale?, styleSecret?, pow?, trace?, minSolveMs?, generator?, clock?, onEvent? })`:

- `challenge({ action, bindTo?, avoid?, type?, level? })` returns the public challenge JSON: `id`,
  `level`, `type`, `image` (data URL), `width`, `height`, `piece`/`pieceWidth`/`pieceHeight` (slider),
  `count`, `columns`/`rows`, `pow`, `issuedAt`, `expiresAt`.
- `verify(solution, { action, bindTo?, required? })` returns `{ ok: true, proof }` or
  `{ ok: false, reason: 'expired' | 'invalid' }`. It never throws for a wrong answer, only when the store
  fails.

## Quick start: browser

With a bundler:

```js
import '@tejaratshayan/kelid-web'; // registers <kelid-captcha>
```

Or one file, no build step (served from npm through a CDN, or copy
`node_modules/@tejaratshayan/kelid-web/dist/kelid.min.js` to your own server):

```html
<script
  type="module"
  src="https://cdn.jsdelivr.net/npm/@tejaratshayan/kelid-web@0.2.1/dist/kelid.min.js"
></script>
<kelid-captcha id="captcha" endpoint="/kelid/challenge" action="contact"></kelid-captcha>
<script type="module">
  const captcha = document.getElementById('captcha');
  captcha.addEventListener('kelid-solved', (event) => {
    // event.detail is the solution object: send it to your server as it is.
    fetch('/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kelid: event.detail, kelidSignals: captcha.signals }),
    });
  });
</script>
```

`dist/kelid.min.js` of `@tejaratshayan/kelid-web` is the single-file bundle (about 42 KB minified, fa and en texts
included); the proof-of-work worker is inline (a Blob), so no second file has to be hosted. With a
strict CSP, allow `worker-src blob:`; without it the proof of work runs on the main thread in short
slices.

| Attribute    | Meaning                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| `endpoint`   | Challenge URL. Default `/kelid/challenge`.                                                                   |
| `action`     | What the challenge is for; must match the server's `action`. Default `default`.                              |
| `locale`     | `fa` or `en`. Default: the page language, else `en`.                                                         |
| `theme`      | `light`, `dark` or `auto` (follows the system; the default).                                                 |
| `level`      | `captcha` (default) or `pow` (invisible: proof of work only).                                                |
| `field`      | Name of a hidden `<input>` that mirrors the solution as JSON, for plain forms.                               |
| `manual`     | Do not load on connect; call `element.load()` (e.g. only when the server asks for a puzzle).                 |
| `accessible` | Show the toggle for the opt-in non-visual text/spoken challenge (requires `accessible: true` on the server). |

| Events (bubble, composed) | `detail`                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| `kelid-solved`            | The solution object to send to your server (single use, expires with the challenge).               |
| `kelid-error`             | `{ code: 'network' \| 'rate-limited' \| 'server' \| 'pow', message, status?, retryAfterSeconds? }` |
| `kelid-expired`           | none: the puzzle or the solved token ran out of time; a fresh puzzle is loading.                   |

Programmatic API: `element.solution` (the solved object, or `undefined`), `element.signals` (client
hints for risk scoring), `element.challenge`, `element.reset(reason?)` (a fresh puzzle; pass the
server's `reason` to show "that was not right" or "timed out"), `element.confirm()` (your server
accepted the solution: only then the widget shows "Verified"; until then it says the answer was
sent, because the browser cannot know whether it was right), `element.refresh()` ("another
puzzle"), `element.load()`, `element.messages = {...}` (text overrides) and `element.fetch = fn`.

A puzzle stays valid for `ttlSeconds` (default 120). The element fetches a fresh puzzle 5 seconds
before that, using the server's own lifetime (`expiresAt - issuedAt`) measured from the moment the
response arrived, so a wrong device clock cannot shorten or stretch it, and shows a note. Requests are
sequence-checked and aborted, so an old response can never replace a newer puzzle, and removing the
element cancels its request, its workers and its timers.

A minimal **headless client** for custom UIs is exported as well:

```js
import { createKelidClient } from '@tejaratshayan/kelid-web/client';

const client = createKelidClient({ endpoint: '/kelid/challenge', action: 'login' });
const challenge = await client.challenge(); // { id, type, image, width, height, pow, deadline, ... }
// Render challenge.image yourself, collect the answer in the picture's own pixels, then:
const solution = await client.solve(challenge, {
  type: 'rotate',
  angle: 120,
  input: 'pointer',
  trace,
});
```

## Verifying in your own route

Call `verify` in the same request that is protected, with the **same `action` and `bindTo`** the
challenge was issued with. The challenge endpoint binds to the device id the browser sends, or to the
address when there is none, which is `dev:<deviceId>` or `ip:<address>`:

```js
app.post('/submit', express.json(), async (req, res) => {
  const verdict = await kelid.verify(req.body.kelid, {
    action: 'contact',
    bindTo: `dev:${req.body.kelidSignals?.deviceId ?? ''}`,
  });
  if (!verdict.ok) {
    return res.status(403).json({ error: 'challenge_required', reason: verdict.reason });
  }
  // verdict.proof is evidence that a puzzle was just solved (see Clearance).
  res.json({ ok: true });
});
```

With the gate (below) the binding is handled for you. After your server accepted call
`element.confirm()`; after a refusal call `element.reset(reason)` in the browser: `expired` means the answer was never judged (the user did nothing wrong).

## Wiring all layers together

A complete example: login protected by risk scoring, rate-limited challenge issuance, puzzle, proof of
work, motion check and clearance, plus a costly SMS action that always needs a puzzle and is covered
by one solved puzzle only a few times.

```js
import express from 'express';
import { Redis } from 'ioredis';
import {
  createClearance,
  createGate,
  createKelid,
  createRisk,
  redisStore,
} from '@tejaratshayan/kelid';
import { kelidExpress, kelidGate } from '@tejaratshayan/kelid/http';

const store = redisStore(new Redis(process.env.REDIS_URL)); // memoryStore() on a single process

const kelid = createKelid({ secret: process.env.KELID_SECRET, store }); // layers 1-3
const risk = createRisk({ store }); // layer 4: scoring (allow | pow | captcha | block)
const clearance = createClearance({ store, risk, ttlSeconds: 1800, costlyBudget: 3 });
const gate = createGate({
  kelid,
  risk,
  store,
  clearance,
  // Challenge issuance is rate limited by default; tune it here (or pass false to do it yourself).
  challengeLimits: { perIp: { limit: 20, windowSeconds: 60 } },
});

const app = express();
app.set('trust proxy', 1); // only behind a proxy you control: req.ip then comes from X-Forwarded-For
app.use(express.json({ limit: '64kb' }));
app.use(kelidExpress(gate)); // POST /kelid/challenge

app.post(
  '/login',
  kelidGate({
    gate,
    action: 'login',
    keys: (req) => ({ account: req.body.user, subject: req.body.user }),
  }),
  async (req, res) => {
    const ok = await checkPassword(req.body.user, req.body.password);
    await gate.recordOutcome(
      {
        action: 'login',
        keys: { ip: req.ip, account: req.body.user },
        signals: req.body.kelidSignals,
      },
      ok ? 'success' : 'failure',
    );
    res.status(ok ? 200 : 401).json({ ok });
  },
);

// A costly action: always a puzzle, but one solved puzzle covers only 3 sends.
app.post(
  '/send-sms',
  kelidGate({ gate, action: 'send-sms', minLevel: 'captcha', cost: 1 }),
  sendSms,
);
```

Browser side, request again after the puzzle is solved:

```js
const res = await fetch('/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ user, password, kelid: captcha.solution, kelidSignals: captcha.signals }),
});
if (res.status === 403) {
  const body = await res.json(); // { error: 'challenge_required', level: 'pow' | 'captcha', action, reason? }
  await captcha.reset(body.reason); // shows the puzzle; on kelid-solved, send the request again
}
```

Responses of the gate:

| Situation                     | Status | Body                                                              |
| ----------------------------- | ------ | ----------------------------------------------------------------- |
| Let through                   | next() | `req.kelid` = `{ level, assessment, cleared }`                    |
| Challenge needed or refused   | 403    | `{ error: 'challenge_required', level, action, reason? }`         |
| Blocked                       | 429    | `{ error: 'blocked', retryAfterSeconds }` plus `Retry-After`      |
| Too many challenges asked     | 429    | `{ error: 'rate_limited', retryAfterSeconds }` plus `Retry-After` |
| Store down, solution to check | 503    | `{ error: 'unavailable' }` (fail closed)                          |

`examples/express` is this program with a page; see it for the full browser flow.

## Express, Fastify and Web Standard (Next.js / Hono / Bun / Deno)

No framework dependency: the helpers use structural types or the Web Standard Fetch API (`Request` / `Response`).

```js
import {
  kelidExpress,
  kelidGate,
  kelidFastify,
  kelidFastifyGate,
  kelidWeb,
  kelidWebGate,
  handleChallengeRequest,
  clientIp,
} from '@tejaratshayan/kelid/http';

app.use(kelidExpress(gateOrKelid, { path: '/kelid/challenge', actions: ['login', 'contact'] }));
app.post('/login', kelidGate({ gate, action: 'login' }), handler);

await fastify.register(kelidFastify, { kelid: gateOrKelid });
fastify.post('/login', { preHandler: kelidFastifyGate({ gate, action: 'login' }) }, handler);

// Next.js App Router, Hono, Remix, SvelteKit, Bun, Deno:
export const POST = kelidWeb(gateOrKelid, { actions: ['login'], trustProxy: true });
const check = kelidWebGate({ gate, action: 'login', trustProxy: true });

// Any other framework or runtime:
const { status, headers, body } = await handleChallengeRequest(gateOrKelid, requestBody, { ip });
```

- `actions` is an allow-list for the actions a browser may request challenges for (anything else is a
  400). Use it.
- `X-Forwarded-For` is ignored unless `trustProxy: true`; with it the right-most entry is used. Never
  enable it unless your proxy overwrites the header, or every per-address limit can be bypassed.
- The challenge body is validated at the trust boundary (`action`, `avoid`, `level`, `deviceId`).

## Store adapters

```js
import { memoryStore, redisStore } from '@tejaratshayan/kelid';

memoryStore(); // tests and single-process apps
redisStore(client); // ioredis, node-redis (v4/v5) or a Valkey client
redisStore(client, { prefix: 'myapp:kelid:' });
```

`memoryStore()` keeps everything in the process: **it is not for multi-instance deployments** (a
challenge issued by one instance could not be verified by another, and rate limits would multiply). It
expires keys lazily plus a periodic sweep and is bounded by `maxKeys`.

`redisStore(client)` talks raw commands (`call` for ioredis, `sendCommand` for node-redis), so no
driver-specific code is needed. Single use is `GETDEL` (Redis 6.2+, Valkey); older servers fall back to
a Lua script automatically. Counters, sliding windows and distinct sets are Lua scripts, each atomic on
the server and touching one key (cluster-safe).

Write your own by implementing `KelidStore`: `set(key, value, ttl, {nx?})`, `get`, `getDel` (atomic),
`del`, `incr(key, ttl)`, `windowHit`, `windowAdd`, `windowCount`, `distinctAdd`, `distinctCount`,
`distinctHas`. `packages/kelid/test/store.contract.ts` is the contract suite to run against it.

## Configuration

`createKelid(options)`:

| Option        | Default                              | Meaning                                                                                                              |
| ------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `secret`      | required                             | Signs challenges and protects stored answers (16+ characters).                                                       |
| `store`       | required                             | A `KelidStore`.                                                                                                      |
| `ttlSeconds`  | `120`                                | Lifetime of a challenge (10 to 3600).                                                                                |
| `types`       | all except `scale`                   | Puzzle types in rotation. `scale` (one-number answer, ~10% blind guess) is opt-in.                                   |
| `locale`      | `en`                                 | Language of the prompt drawn inside the `icons` picture: `en` or `fa`. Accessible prompts are always English.        |
| `accessible`  | `false`                              | Opt-in non-visual text/spoken challenge (WCAG) for screen-reader users; see [Accessibility](#accessibility).         |
| `styleSecret` | from `secret`                        | Per-deployment look (see above).                                                                                     |
| `pow`         | `{ difficulty: 100000 }`             | Largest secret number (expected work is half). `false` switches proof of work off.                                   |
| `trace`       | on                                   | `false` switches the motion check off; `{ limits: { ... } }` tunes `TRACE_LIMITS` (e.g. `minDragDurationMs`).        |
| `minSolveMs`  | `800`                                | An answer sooner than this after issue is a script.                                                                  |
| `checkbox`    | off                                  | `true` or `{ minElapsedMs }` enables the opt-in [checkbox level](#the-im-not-a-robot-checkbox-level) (needs `pow`).  |
| `generator`   | `{ concurrency: 1, maxPending: 24 }` | Drawing is CPU work on the event loop: at most `concurrency` at once, `maxPending` may wait; more are refused (429). |
| `clock`       | `Date.now`                           | Clock in ms (tests).                                                                                                 |
| `onEvent`     | none                                 | Hook for metrics: `{ event: 'challenge', type }` and `{ event: 'verify', type, outcome, finding? }`.                 |

`createRisk({ store, config?, clock?, onError? })`: `config` is a deep partial of `RiskConfig`
(`DEFAULT_RISK_CONFIG`). Highlights:

| Key                             | Default                                                                                                               | Meaning                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `thresholds`                    | `pow 30`, `captcha 60`, `block 90`                                                                                    | Score bands.                                                                                           |
| `factors.accountFailures15m`    | 7 per failure, cap 60                                                                                                 | Failures counted against the account in 15 minutes (also `24h`: 3, cap 30).                            |
| `factors.ipFailures15m` / `24h` | 4 cap 45 / 1 cap 20                                                                                                   | Same for the address; `ipPrefixFailures15m` 1 cap 30 for the /24 or /48; `deviceFailures15m` 4 cap 40. |
| `factors.ipVelocity1m`          | 2 per request, cap 30                                                                                                 | Requests of this action per address in the last minute.                                                |
| `factors.distinctSubjectsPerIp` | 3 per extra subject, cap 50                                                                                           | Distinct accounts tried from one address in 24 h (device: 4, cap 40).                                  |
| `signals`                       | `newDevice 15`, `fastFill 25`, `webdriver 60`, `untrusted 60`, `missingJs 30`, `automationUserAgent 40`, `noDevice 5` | Fixed additions.                                                                                       |
| `checkbox`                      | `threshold 45`, `assistedMargin 10`                                                                                   | Score band of the [checkbox level](#the-im-not-a-robot-checkbox-level) (only used when it is enabled). |
| `minFillTimeMs`                 | `800`                                                                                                                 | A form filled faster than this is not a person.                                                        |
| `attackMode`                    | 300 failures in 5 min, +30                                                                                            | Deployment-wide failure rate that adds points to every score.                                          |
| `degradedPenalty`               | `30`                                                                                                                  | Points added when the store cannot be read (fail safe).                                                |
| `blockRetryAfterSeconds`        | `300`                                                                                                                 | `Retry-After` of a block.                                                                              |

With the defaults and a known device on one account: the first failure is let through, the second asks
for proof of work, the third and fourth for a puzzle, and the fifth within 15 minutes is blocked; a new
device is one step stricter. Weights are summed because one failure is counted against account,
address, network and device at once. Invalid overrides throw at startup.

`createGate({ kelid, risk, store, clearance?, challengeLimits?, clock?, onError? })`: see
[Rate limiting](#rate-limiting) and [Clearance](#clearance-and-the-costly-action-budget).
`gate.enforce({ action, keys: { ip, account?, subject? }, signals?, userAgent?, solution?, cost?, minLevel? })`
returns `{ level, assessment, cleared }` or throws `KelidGateError` (`code`, `status`, `body`,
`headers`).

## Rate limiting

Layer 4 has two parts that share the store. Both are optional, but the gate rate limits challenge
issuance by default.

**Challenge issuance** is rate limited by the gate to stop puzzle harvesting: per IP (20 per minute),
per /24 or /48 network (100 per minute) and per device (20 per minute), each a sliding window, atomic
across instances. Refusals are 429 with `Retry-After`. The generator itself is also bounded
(`generator.maxPending`), so a flood cannot starve the event loop.

**Your own limits** use the same engine:

```js
import { createRateLimiter } from '@tejaratshayan/kelid';

const limiter = createRateLimiter({
  store,
  rules: {
    'sms:ip': { limit: 5, windowSeconds: 3600 },
    'sms:account': { limit: 3, windowSeconds: 3600 },
  },
  onStoreError: 'deny', // default: fail safe. 'allow' prefers availability.
});
const result = await limiter.consumeAll([
  ['sms:ip', ip],
  ['sms:account', userId],
]);
if (!result.allowed) res.set('Retry-After', String(result.retryAfterSeconds)).sendStatus(429);
```

Refused events are not counted, so a client that keeps hammering does not extend its own lock-out.
This holds per rule: `consumeAll` consumes the pairs in order and stops at the first refusal, so the
rules before the refusing one have already counted the event (the store cannot undo a count).
Keys are hashed before they are stored. Hooks: `onError` receives store errors; the gate exposes its
limiter as `gate.limiter`. `ipPrefix(address)` and `dimensionKeys({ ip, device, account })` help to
build keys per address, network, device and account.

## Risk scoring

`risk.assess(action, { ip, account?, subject? }, { signals?, userAgent? })` scores an attempt and
counts it (velocity and distinct-account statistics include the request). `risk.recordOutcome(action,
keys, 'success' | 'failure', { signals })` feeds the counters. A store outage never throws: the score is
computed from the client signals alone plus `degradedPenalty` and the assessment is flagged
`degraded`. The gate fails closed when it has to check a solution it cannot read.

Client signals come from `element.signals` (`deviceId`, `fillTimeMs`, `webdriver`, `jsOk`). They are
untrusted hints; they can only help against careless attackers and never replace the counters.

## Clearance and the costly-action budget

After a correct puzzle, `createClearance` remembers (per action family, device, network prefix and
subject; default 30 minutes) that this device passed, so the next attempts are not challenged again.
It is not consumed by use but it ends when: new failures pile up, the score rises, attack mode starts,
an automation signal appears, a block happens, or the **costly-action budget** is used up.

A costly action is one that costs you money or reputation (SMS, email, payment). Pass `cost: 1` and
`minLevel: 'captcha'`: the action always needs a puzzle unless a clearance covers it, and a clearance
covers only `costlyBudget` costly actions (default 3; the puzzle that earned it counts as the first).
The budget is an atomic counter, so of N parallel sends exactly the budget passes. Cheap actions
(`cost: 0`) are not limited.

Only a `KelidProof` (returned by a successful `verify`) can grant a clearance, so one can never be
minted without a verified answer. The invisible proof of work is not waived by a clearance.

## The "I'm not a robot" checkbox level

An opt-in level between the invisible proof of work and the puzzle, for requests that are a little
suspicious but do not yet deserve a picture. Off by default; when it is off, nothing described here
changes behaviour (`minLevel: 'checkbox'` then asks for a puzzle).

```ts
const kelid = createKelid({ secret, store, checkbox: true }); // or { minElapsedMs: 400 }
const gate = createGate({ kelid, risk, store, clearance });
```

Levels become `allow` (below 30), `pow` (30 to 44), `checkbox` (45 to 59, `risk.config.checkbox.threshold`),
`captcha` (60 to 89), `block`. `minLevel: 'checkbox'` works too. In the browser, set the `level`
attribute the way you already do for `pow`: `<kelid-captcha level="checkbox">`. The widget shows one
focusable `role="checkbox"` control ("I'm not a robot", localized, light/dark/RTL, focus ring, reduced
motion respected) with a live status. The proof of work starts when it is shown.

**What it checks.** The challenge is one-time, has a random 128-bit id, is HMAC-bound to the device
(or address) and the action, lives 120 s and always carries proof of work, scaled up like the others
after failures. The browser sends `{ id, powNumber, type: 'checkbox', input, click, box, elapsedMs, trace }`:
how the box was operated (`pointer`, `keyboard`, `touch`), where it was hit, how long it had been on
screen, and the pointer's approach (samples over the widget, at most 400). The server validates every
field strictly, verifies the proof of work, consumes the challenge atomically (parallel submissions of
one solution yield one pass), and refuses outright what cannot be true: a click outside the box, a view
time longer than the challenge lived or than the server itself measured, a replayed approach trace
(also when its first use only escalated).

**Escalation instead of failure.** A valid but doubtful answer is not counted as a failure: the gate
throws `challenge_required` with `level: 'captcha'` (no reason, never which rule fired) and the same
widget moves on to a puzzle (`element.escalate()`; see below). Doubtful means: clicked within 400 ms,
a pointer approach that does not look like a hand (too few samples, constant speed, a ruler line, not
ending at the click), another network prefix or user agent than the challenge was issued to, an
untrusted-event signal, attack mode or a degraded store, and a keyboard or touch activation while the
score is already 10 points above the checkbox threshold (they have no approach to look at, so they never
get an easy pass at elevated risk). At most 3 escalations per device and per address in 15 minutes
are tolerated; after that a request for a checkbox is answered with a puzzle straight away. A wrong
checkbox (bad proof of work, replay, malformed) is `invalid`, an old one `expired`, as for puzzles.

```ts
// Browser: your server answered { error: 'challenge_required', level: 'captcha' } to a checkbox.
captcha.escalate(); // same element, now a puzzle, with a "Please solve the puzzle" note
```

**What a pass is worth.** The proof has `level: 'checkbox'`. It satisfies a `pow` or `checkbox`
requirement, never a `captcha` one, and it never grants a [clearance](#clearance-and-the-costly-action-budget)
(a solved puzzle can waive a later checkbox, not the other way round). Costly actions keep
`minLevel: 'captcha'`.

**Honest limits.** A checkbox cannot prove a human: a script can post a believable trace, and keyboard
input has no trace at all. Its strength is the proof of work (a cost per attempt), the one-time
binding to action and device, the escalation to a real puzzle whenever anything looks off, and the
rate limits and risk counters around it. The client signals only ever raise the risk. Use it to
spare ordinary visitors a puzzle, not to guard a costly action.

### Out-of-band alternative (WCAG 2.2 SC 3.3.8)

Someone who cannot solve a puzzle or a checkbox needs another way. Kelid cannot send an SMS or e-mail,
so you do it, and tell the gate afterwards:

```ts
// Only AFTER your own verification succeeded (you sent the code and checked it).
await gate.passOutOfBand({
  action: 'login',
  keys: { ip, account },
  signals: { deviceId },
});
// ... then run the request again without a solution: the gate lets it through once.
```

It leaves a single-use pass (5 minutes) for exactly this action, this device (or address, without a
device id) and this account, and returns a `KelidProof` of level `checkbox`. The next `enforce` for
that, at the `pow` or `checkbox` level and without a solution, passes. It never satisfies a `captcha`
level, is not a clearance, and is limited to 3 per hour per account and per address
(`KelidGateError` `rate_limited`). It is as strong as your code verification: never call it on a
client's say-so.

## Theming

The element is styled through CSS custom properties on the host, so a page restyles it from outside:

```css
kelid-captcha {
  --kelid-accent: #0a7d5a;
  --kelid-radius: 8px;
  --kelid-font: 'Vazirmatn', system-ui, sans-serif;
  --kelid-max-width: 420px;
}
```

Variables: `--kelid-bg`, `--kelid-surface`, `--kelid-fg`, `--kelid-muted`, `--kelid-border`,
`--kelid-accent`, `--kelid-accent-fg`, `--kelid-ok`, `--kelid-warn-bg`, `--kelid-warn-fg`,
`--kelid-error`, `--kelid-radius`, `--kelid-font`, `--kelid-max-width`. `theme="dark"` or
`theme="auto"` (follows `prefers-color-scheme`) switches the built-in dark palette; the parts
`root`, `title`, `text`, `note`, `error`, `button` and `puzzle` can be styled with `::part()`.

## Internationalisation

Core `@tejaratshayan/kelid-web` bundles English (`en`) and Persian (`fa`, RTL) to stay lean (`~58 KB` minified). Seven additional locales — Arabic (`ar`, RTL), Turkish (`tr`), German (`de`), French (`fr`), Spanish (`es`), Russian (`ru`), and Simplified Chinese (`zh`) — are shipped in the tree-shakeable `@tejaratshayan/kelid-web/locales` subpath (or pre-registered in `@tejaratshayan/kelid-web/bundle-all` / `dist/kelid.all.min.js` for zero-build `<script>` usage). Set `locale="..."` or rely on the page `lang` attribute.

```js
// Load only the extra locale(s) you need, or register all 7 at once:
import { registerLocale } from '@tejaratshayan/kelid-web';
import { ar, registerAllLocales } from '@tejaratshayan/kelid-web/locales';

registerLocale('ar', ar, 'rtl');
// Or register all 7 extra locales (ar, tr, de, fr, es, ru, zh):
registerAllLocales();
```

Register any custom language pack at runtime (both in the browser and for the server `icons` prompt):

```js
// Browser (@tejaratshayan/kelid-web): register a new locale with optional RTL direction
import { registerLocale } from '@tejaratshayan/kelid-web';

registerLocale('ja', { title: 'セキュリティチェック', confirm: '確認' }, 'ltr');
```

```js
// Server (kelid): optionally register a custom prompt for the `icons` puzzle image
import { registerPromptLocale } from '@tejaratshayan/kelid';

registerPromptLocale('tr', { text: 'Tap in order', digits: ['1', '2', '3', '4'], rtl: false });
```

Or override single messages on one element:

```js
captcha.messages = {
  title: 'Are you human?',
  rotate: { left: 'Left' },
  tooMany: 'Slow down: {seconds} s',
};
```

Placeholders use `{name}`. The prompt of the `icons` puzzle is drawn into the picture; choose its
language on the server with `createKelid({ locale })`.

## Accessibility

- Every puzzle has a non-pointer path. Slider: arrow keys move the piece in both axes (Shift for bigger
  steps), Enter confirms. Rotate: arrow keys and two buttons. Icons: arrow keys move a marker, Enter or
  Space taps, Backspace undoes. Swap, pair and shadow: tap or drag, or arrow keys (tile by tile for
  swap), Enter or Space to choose, Backspace to undo.
- Controls have roles, labels and live-region progress texts in both languages, a visible focus ring
  and 40 px or larger targets; instructions are plain text, not only part of the picture.
- Pointer events cover mouse, pen and touch. Keyboard input is marked `input: keyboard` and has a weaker
  trace, which the server accepts under its own rules.
- **Opt-in non-visual / spoken alternative (WCAG):** Enable `createKelid({ ..., accessible: true })` on the server and add the `accessible` attribute to `<kelid-captcha accessible>`. Users can toggle to a short randomized verbal/logic prompt, always in English (it is read aloud, and browsers rarely have a voice for other languages; answers typed with Persian or Arabic digits are accepted), with ARIA live announcements and an optional browser Web Speech API **Listen** button. _Honest trade-off:_ plain-text prompts are easier for LLM solvers than raster puzzles, so accessible mode is **off by default** and relies primarily on SHA-256 proof of work, `minSolveMs`, rate limiting, and risk scoring. The gate always rate limits it (5 per 15 minutes per address and per device, even with `challengeLimits: false`) and asks 4x the proof of work, so a bot cannot simply pick it to skip the picture.

## Browser support

Evergreen browsers (Chrome, Edge, Firefox, Safari from about 2021): custom elements v1, Shadow DOM,
pointer events, `Blob` workers, ES2020. `color-mix()` is used only for a cosmetic cursor background and
degrades gracefully. No polyfills are included.

## Performance

Drawing is CPU work on the server's event loop, bounded by `generator` (a queue plus a 429 when full).
Measured on one machine (Windows 11, Node 24, x64), 100 challenges per type with the default style,
one at a time (`npm run bench`):

| Type     | Median ms | p95 ms | Payload KB |
| -------- | --------- | ------ | ---------- |
| `slider` | 27.1      | 51.0   | 32.5       |
| `rotate` | 22.2      | 29.5   | 14.2       |
| `icons`  | 43.6      | 79.7   | 29.1       |
| `swap`   | 23.4      | 34.2   | 31.0       |
| `pair`   | 33.1      | 49.8   | 34.8       |
| `shadow` | 40.1      | 67.1   | 29.9       |

Numbers vary with hardware: run `npm run bench` for yours. Verification is a store round trip plus a
SHA-256, well under a millisecond of CPU. The core browser bundle (`en` + `fa`) is about 58 KB minified (`dist/kelid.all.min.js` with all 9 locales is ~103 KB).

## FAQ

**Is this a drop-in reCAPTCHA replacement?** For the "is this a person" check on a form, yes, and it
keeps data on your servers. It has no network-wide reputation, so the risk engine's local counters are
what tell a first-time attacker from a user.

**Do users see a puzzle on every request?** No. With the gate, most users never do. Without it
(`createKelid` alone) every challenge is a puzzle.

**Can I use it without Express?** Yes. `handleChallengeRequest` and `kelid.verify` are
framework-free, and `examples/vanilla` uses only `node:http`.

**Multiple instances?** Use `redisStore`. With `memoryStore` a challenge issued by one instance cannot
be verified by another.

**Why did verification say `expired`?** The challenge is gone (timed out, already used, never issued)
or was issued for another action or binding. The answer was never judged. `invalid` means it was judged
and failed.

**Does it work behind a proxy?** Yes: set `trustProxy` only if the proxy overwrites
`X-Forwarded-For`, and make sure the app sees the real client address (most limits are keyed on it).

**Can I run the motion check on a touch-only kiosk or with a switch device?** Keyboard input is
supported and marked as such. Loosen single rules with `trace: { limits: { ... } }`, or turn the check
off with `trace: false`.

**Flutter or mobile apps?** This repository contains the Node library, the PHP library and the web element. The
wire format (challenge JSON, solution object, proof of work) is described by the types and can be
implemented by any client.

## Development

```sh
npm install
npm run build         # kelid and @tejaratshayan/kelid-web
npm test              # vitest (set REDIS_URL to also run the store contract on a real server)
npm run test:coverage # vitest with v8 coverage report (text + lcov)
npm run test:e2e      # Playwright real-browser Chromium E2E tests (run after build)
npm run lint
npm run bench         # per-type generation time
```

## License

MIT. Copyright (c) 2026 Sajjad Servatjoo. See [LICENSE](LICENSE).

The prompt glyph outlines in `packages/kelid/src/puzzle/prompt-glyphs.ts` are derived from Vazirmatn
Bold, licensed under the SIL Open Font License 1.1 (see `licenses/OFL-Vazirmatn.txt`).
