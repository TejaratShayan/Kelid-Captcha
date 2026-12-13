# Kelid + Hono / Next.js App Router Example

Uses `kelidWeb` and `kelidWebGate` from `@tejaratshayan/kelid/http` (Web Standard Fetch API `Request` / `Response`).

- `server.ts`: complete Hono server with `POST /kelid/challenge` and risk-gated `POST /login`.
- The exact same `kelidWeb` handler works in **Next.js App Router** (`app/api/kelid/challenge/route.ts`):

```ts
export const POST = kelidWeb(gate, { actions: ['login'], trustProxy: true });
```

## IP source (required)

A fetch `Request` carries no client address, so `kelidWeb` and `kelidWebGate` need either
`trustProxy: true` (right-most `X-Forwarded-For` entry; only behind a proxy you control) or
`ip: (request) => address`. Without one they throw at start-up.

## Checkbox level

`server.ts` enables the opt-in "I'm not a robot" level with `createKelid({ checkbox: true })` and
protects `POST /comment` with `minLevel: 'checkbox'`. In the browser use
`<kelid-captcha level="checkbox" action="comment" endpoint="/kelid/challenge">`. When the server
answers `{ error: 'challenge_required', level: 'captcha' }` to a checkbox (a doubtful answer, not a
failure), call `element.escalate()` and the same widget turns into a puzzle. See
[the checkbox section of the main README](../../README.md#the-im-not-a-robot-checkbox-level).
