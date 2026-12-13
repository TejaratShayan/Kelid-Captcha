import { Body, Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  clientIp,
  handleChallengeRequest,
  userAgentOf,
  type ClientSignals,
} from '@tejaratshayan/kelid';
import { KelidGuard, KelidProtect } from './kelid.guard.js';
import { KelidService } from './kelid.service.js';

interface HttpReq {
  ip?: string;
  socket?: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
}

interface HttpRes {
  status(code: number): HttpRes;
  setHeader(key: string, value: string): void;
  json(body: unknown): void;
}

@Controller()
export class KelidController {
  constructor(private readonly kelidService: KelidService) {}

  /** Challenge endpoint consumed by `<kelid-captcha endpoint="/kelid/challenge">`. */
  @Post('kelid/challenge')
  async challenge(@Body() body: unknown, @Req() req: HttpReq, @Res() res: HttpRes): Promise<void> {
    const result = await handleChallengeRequest(
      this.kelidService.gate,
      body,
      { ip: clientIp(req), userAgent: userAgentOf(req) },
      { actions: ['login', 'comment', 'send-sms'] },
    );
    for (const [key, value] of Object.entries(result.headers)) res.setHeader(key, value);
    res.status(result.status).json(result.body);
  }

  /** Risk-scored login: normal users see no puzzle; repeated failures escalate automatically. */
  @Post('auth/login')
  @UseGuards(KelidGuard)
  @KelidProtect({ action: 'login' })
  async login(
    @Body() body: { user?: string; password?: string; kelidSignals?: ClientSignals },
    @Req() req: HttpReq,
  ) {
    const ok = body.user === 'alice' && body.password === 'correct horse';
    await this.kelidService.gate.recordOutcome(
      {
        action: 'login',
        keys: { ip: clientIp(req), account: body.user },
        signals: body.kelidSignals,
      },
      ok ? 'success' : 'failure',
    );
    return { ok };
  }

  /**
   * Everybody gets at least the "I'm not a robot" box. A doubtful box is answered with
   * `{ error: 'challenge_required', level: 'captcha' }`: the browser calls `element.escalate()`.
   */
  @Post('comments')
  @UseGuards(KelidGuard)
  @KelidProtect({ action: 'comment', minLevel: 'checkbox' })
  comment() {
    return { posted: true };
  }

  /** Costly action: always requires a puzzle (one solved puzzle covers 3 sends via clearance). */
  @Post('auth/send-sms')
  @UseGuards(KelidGuard)
  @KelidProtect({ action: 'send-sms', minLevel: 'captcha', cost: 1 })
  sendSms() {
    return { sent: true };
  }
}
