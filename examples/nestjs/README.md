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
