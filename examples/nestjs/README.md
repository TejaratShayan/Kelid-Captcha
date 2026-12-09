# Kelid + NestJS Example

Drop-in NestJS integration using `KelidService`, `KelidGuard` (`@UseGuards`), and `@KelidProtect()`:

- `kelid.service.ts`: configures `createKelid` (with `worker_threads` enabled), `createRisk`, `createClearance`, and `createGate`, and terminates workers cleanly in `onModuleDestroy`.
- `kelid.guard.ts`: NestJS `CanActivate` guard + `@KelidProtect({ action, minLevel, cost })` decorator that converts `KelidGateError` into `HttpException` with `Retry-After`.
- `kelid.controller.ts`: exposes `POST /kelid/challenge`, risk-gated `POST /auth/login`, and costly `POST /auth/send-sms`.

Register them in your `AppModule`:

```ts
@Module({
  controllers: [KelidController],
  providers: [KelidService, KelidGuard],
})
export class AppModule {}
```

## Checkbox level

`kelid.service.ts` enables the opt-in "I'm not a robot" level (`checkbox: true`). `POST /comments`
in the controller is protected with `@KelidProtect({ action: 'comment', minLevel: 'checkbox' })`, and
the challenge endpoint forwards the user agent (`userAgentOf(req)`) so a checkbox answered from
another client is escalated. In the browser use `<kelid-captcha level="checkbox" action="comment">`
and call `element.escalate()` when the server answers `{ error: 'challenge_required', level:
'captcha' }` (a doubtful box is not a failure). Behind a proxy you control, pass
`clientIp(req, { trustProxy: true })` and `trustProxy: true` in `@KelidProtect`.
