import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  clientIp,
  KelidGateError,
  userAgentOf,
  type ClientSignals,
  type GateRequest,
} from '@tejaratshayan/kelid';
import { KelidService } from './kelid.service.js';

export const KELID_META_KEY = 'kelid:protect';

export interface KelidProtectOptions {
  readonly action: string;
  readonly minLevel?: GateRequest['minLevel'];
  readonly cost?: number;
  readonly trustProxy?: boolean;
}

/** Marks a NestJS route handler to be protected by `KelidGuard`. */
export const KelidProtect = (options: KelidProtectOptions) => SetMetadata(KELID_META_KEY, options);

@Injectable()
export class KelidGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly kelidService: KelidService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.getAllAndOverride<KelidProtectOptions | undefined>(KELID_META_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (meta === undefined) return true;

    const req = context.switchToHttp().getRequest<{
      ip?: string;
      socket?: { remoteAddress?: string };
      headers: Record<string, string | string[] | undefined>;
      body?: Record<string, unknown>;
      kelid?: unknown;
    }>();
    const res = context.switchToHttp().getResponse<{ setHeader?(k: string, v: string): void }>();
    const body = req.body ?? {};
    const account = typeof body.user === 'string' ? body.user : undefined;

    try {
      req.kelid = await this.kelidService.gate.enforce({
        action: meta.action,
        keys: {
          ip: clientIp(req, { trustProxy: meta.trustProxy === true }),
          ...(account !== undefined && { account, subject: account }),
        },
        signals: body.kelidSignals as ClientSignals | undefined,
        userAgent: userAgentOf(req),
        solution: body.kelid,
        ...(meta.cost !== undefined && { cost: meta.cost }),
        ...(meta.minLevel !== undefined && { minLevel: meta.minLevel }),
      });
      return true;
    } catch (error) {
      if (error instanceof KelidGateError) {
        for (const [header, value] of Object.entries(error.headers)) {
          res.setHeader?.(header, value);
        }
        throw new HttpException(error.body, error.status);
      }
      throw error;
    }
  }
}
