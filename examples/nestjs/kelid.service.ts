import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import {
  createClearance,
  createGate,
  createKelid,
  createRisk,
  memoryStore,
  type Gate,
  type Kelid,
} from '@tejaratshayan/kelid';

/**
 * Provides Kelid (all 4 layers: puzzle, PoW, motion check, rate limit, risk & clearance) as a
 * NestJS singleton service. Swap `memoryStore()` for `redisStore(redis)` in multi-instance setups.
 */
@Injectable()
export class KelidService implements OnModuleDestroy {
  readonly kelid: Kelid;
  readonly gate: Gate;

  constructor() {
    const store = memoryStore();
    this.kelid = createKelid({
      secret: process.env.KELID_SECRET ?? 'change-me-to-a-long-random-string',
      store,
      locale: 'en',
      // Opt-in "I'm not a robot" level (see the README); doubtful boxes escalate to a puzzle.
      checkbox: true,
      // Offload PNG drawing to worker_threads so NestJS request latency stays flat under load.
      generator: { workers: 2 },
    });
    const risk = createRisk({ store });
    const clearance = createClearance({ store, risk, costlyBudget: 3 });
    this.gate = createGate({ kelid: this.kelid, risk, store, clearance });
  }

  async onModuleDestroy(): Promise<void> {
    await this.kelid.close();
  }
}
