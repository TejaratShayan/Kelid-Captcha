# Kelid + Hono / Next.js App Router Example

Uses `kelidWeb` and `kelidWebGate` from `kelid/http` (Web Standard Fetch API `Request` / `Response`).

- `server.ts`: complete Hono server with `POST /kelid/challenge` and risk-gated `POST /login`.
- The exact same `kelidWeb` handler works in **Next.js App Router** (`app/api/kelid/challenge/route.ts`):

```ts
export const POST = kelidWeb(gate, { actions: ['login'], trustProxy: true });
```
