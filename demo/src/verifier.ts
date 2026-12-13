import { generateAccessibleChallenge } from '../../packages/kelid/src/puzzle/accessible.js';
import { isPuzzleAnswerCorrect } from '../../packages/kelid/src/puzzle/answer-check.js';
import { checkTrace, TRACE_LIMITS } from '../../packages/kelid/src/puzzle/trace-check.js';
import type { PuzzleAnswer } from '../../packages/kelid/src/puzzle/types.js';
import type {
  KelidChallenge,
  KelidLevel,
  KelidSolution,
  KelidType,
} from '../../packages/kelid/src/types.js';

export interface PoolEntry {
  readonly type: KelidType;
  readonly locale: 'en' | 'fa';
  readonly image: string;
  readonly piece?: string;
  readonly width: number;
  readonly height: number;
  readonly pieceWidth?: number;
  readonly pieceHeight?: number;
  readonly count?: number;
  readonly columns?: number;
  readonly rows?: number;
  readonly answer: PuzzleAnswer;
}

interface ActiveChallenge {
  readonly level: KelidLevel;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly pow: { salt: string; challenge: string; maxNumber: number };
  readonly answer?: PuzzleAnswer;
}

export interface DemoVerdict {
  readonly ok: boolean;
  readonly reason:
    'ok' | 'expired' | 'wrong-answer' | 'bad-pow' | 'too-fast' | 'trace' | 'escalate';
  readonly finding?: string;
  readonly solveMs: number;
}

/** A box activated sooner than this after it was shown is doubtful (the real default). */
const CHECKBOX_MIN_ELAPSED_MS = 400;

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomInt(maxExclusive: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] as number) % maxExclusive;
}

/**
 * Browser-side replica of the Kelid server for the static GitHub Pages playground:
 * serves real pre-rendered Kelid puzzles, issues fresh SHA-256 PoW challenges, and judges
 * solutions with the exact `isPuzzleAnswerCorrect` and `checkTrace` functions from `@tejaratshayan/kelid`.
 */
export function createDemoServer(pool: readonly PoolEntry[]) {
  const active = new Map<string, ActiveChallenge>();
  const seenTraces = new Set<string>();
  const cursors = new Map<string, number>();

  let forcedType: KelidType | 'auto' = 'auto';
  let locale: 'en' | 'fa' = 'en';
  let powDifficulty = 50_000;
  let simulateDoubtful = false;

  function pickPuzzle(avoid?: KelidType): PoolEntry {
    const wantedLocale = locale;
    let candidates = pool.filter((entry) =>
      entry.type === 'icons' ? entry.locale === wantedLocale : entry.locale === 'en',
    );
    if (forcedType !== 'auto') {
      candidates = candidates.filter((entry) => entry.type === forcedType);
    } else {
      // `scale` is opt-in on a real server (not in DEFAULT_KELID_TYPES): not in the random rotation.
      candidates = candidates.filter((entry) => entry.type !== 'scale');
    }
    if (forcedType === 'auto' && avoid !== undefined) {
      const filtered = candidates.filter((entry) => entry.type !== avoid);
      if (filtered.length > 0) candidates = filtered;
    }
    const key = `${forcedType}:${wantedLocale}`;
    const index = (cursors.get(key) ?? randomInt(candidates.length)) % candidates.length;
    cursors.set(key, index + 1);
    return candidates[index] as PoolEntry;
  }

  async function issueChallenge(body: {
    action?: string;
    level?: KelidLevel;
    avoid?: KelidType;
    accessible?: boolean;
  }): Promise<KelidChallenge> {
    const level: KelidLevel =
      body.level === 'pow' ? 'pow' : body.level === 'checkbox' ? 'checkbox' : 'captcha';
    const id = randomHex(16);
    const issuedAtMs = Date.now();
    const ttlSeconds = 120;
    const expiresAtMs = issuedAtMs + ttlSeconds * 1000;
    const salt = `${id}.${Math.floor(expiresAtMs / 1000)}.${randomHex(6)}`;
    const secretNum = randomInt(powDifficulty + 1);
    const digest = await sha256Hex(`${salt}${secretNum}`);
    const pow = {
      algorithm: 'SHA-256' as const,
      salt,
      challenge: digest,
      maxNumber: powDifficulty,
      signature: randomHex(32),
    };

    if (level === 'pow' || level === 'checkbox') {
      active.set(id, { level, issuedAtMs, expiresAtMs, pow });
      return {
        id,
        level,
        pow,
        issuedAt: new Date(issuedAtMs).toISOString(),
        expiresAt: new Date(expiresAtMs).toISOString(),
      };
    }

    if (body.accessible === true) {
      const acc = generateAccessibleChallenge(locale);
      active.set(id, {
        level,
        issuedAtMs,
        expiresAtMs,
        pow,
        answer: { kind: 'accessible', expected: acc.expected },
      });
      return {
        id,
        level,
        accessible: true,
        prompt: acc.prompt,
        pow,
        issuedAt: new Date(issuedAtMs).toISOString(),
        expiresAt: new Date(expiresAtMs).toISOString(),
      };
    }

    const entry = pickPuzzle(body.avoid);
    active.set(id, { level, issuedAtMs, expiresAtMs, pow, answer: entry.answer });
    return {
      id,
      level,
      type: entry.type,
      image: entry.image,
      width: entry.width,
      height: entry.height,
      ...(entry.piece !== undefined && { piece: entry.piece }),
      ...(entry.pieceWidth !== undefined && { pieceWidth: entry.pieceWidth }),
      ...(entry.pieceHeight !== undefined && { pieceHeight: entry.pieceHeight }),
      ...(entry.count !== undefined && { count: entry.count }),
      ...(entry.columns !== undefined && { columns: entry.columns }),
      ...(entry.rows !== undefined && { rows: entry.rows }),
      pow,
      issuedAt: new Date(issuedAtMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  async function verifySolution(solution: KelidSolution): Promise<DemoVerdict> {
    const stored = active.get(solution.id);
    active.delete(solution.id); // single use
    if (stored === undefined || Date.now() > stored.expiresAtMs) {
      return { ok: false, reason: 'expired', solveMs: 0 };
    }
    const solveMs = Date.now() - stored.issuedAtMs;
    const expected = await sha256Hex(`${stored.pow.salt}${solution.powNumber}`);
    if (expected !== stored.pow.challenge) {
      return { ok: false, reason: 'bad-pow', solveMs };
    }
    if (stored.level === 'checkbox') {
      // Simplified replica of the server rules: the real one also weighs the pointer approach,
      // the network prefix and user agent, and the risk score (see the README).
      const box = solution.box;
      const click = solution.click;
      const sane =
        solution.type === 'checkbox' &&
        box !== undefined &&
        click !== undefined &&
        click.x >= 0 &&
        click.y >= 0 &&
        click.x <= box.width &&
        click.y <= box.height;
      if (!sane) return { ok: false, reason: 'wrong-answer', solveMs };
      // The demo names why (a real gate never tells the client which rule fired).
      if (simulateDoubtful) {
        return { ok: false, reason: 'escalate', finding: 'simulated', solveMs };
      }
      if ((solution.elapsedMs ?? 0) < CHECKBOX_MIN_ELAPSED_MS) {
        return {
          ok: false,
          reason: 'escalate',
          finding: `too-fast: clicked ${solution.elapsedMs ?? 0} ms after the box appeared (minimum ${CHECKBOX_MIN_ELAPSED_MS} ms)`,
          solveMs,
        };
      }
      return { ok: true, reason: 'ok', solveMs };
    }
    if (stored.level === 'pow' || stored.answer === undefined) {
      return { ok: true, reason: 'ok', solveMs };
    }
    if (stored.answer.kind === 'accessible') {
      if (!isPuzzleAnswerCorrect(stored.answer, solution)) {
        return { ok: false, reason: 'wrong-answer', solveMs };
      }
      if (solveMs < 800) return { ok: false, reason: 'too-fast', solveMs };
      return { ok: true, reason: 'ok', solveMs };
    }
    if (solution.type !== stored.answer.kind || !isPuzzleAnswerCorrect(stored.answer, solution)) {
      return { ok: false, reason: 'wrong-answer', solveMs };
    }
    if (solveMs < 800) {
      return { ok: false, reason: 'too-fast', solveMs };
    }
    const finding = checkTrace(
      {
        type: stored.answer.kind,
        input: solution.input ?? 'pointer',
        trace: solution.trace,
        x: solution.x,
        y: solution.y,
        ...(stored.answer.kind === 'slider' && {
          piece: {
            size: stored.answer.size,
            startX: stored.answer.start.x,
            startY: stored.answer.start.y,
          },
        }),
        taps: solution.taps,
      },
      TRACE_LIMITS,
    );
    if (finding !== null) {
      return { ok: false, reason: 'trace', finding, solveMs };
    }
    if (
      (solution.input ?? 'pointer') === 'pointer' &&
      solution.trace !== undefined &&
      solution.trace.length >= 8
    ) {
      const deltas = solution.trace
        .slice(1)
        .map((b, i) => {
          const a = solution.trace![i]!;
          return `${b.t - a.t},${Math.round(b.x - a.x)},${Math.round(b.y - a.y)}`;
        })
        .join(';');
      const fp = await sha256Hex(deltas);
      if (seenTraces.has(fp)) {
        return { ok: false, reason: 'trace', finding: 'replayed-trace', solveMs };
      }
      seenTraces.add(fp);
    }
    return { ok: true, reason: 'ok', solveMs };
  }

  const demoFetch = (async (_url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      action?: string;
      level?: KelidLevel;
      avoid?: KelidType;
    };
    const challenge = await issueChallenge(body);
    return new Response(JSON.stringify(challenge), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }) as typeof fetch;

  return {
    fetch: demoFetch,
    verify: verifySolution,
    setForcedType(next: KelidType | 'auto') {
      forcedType = next;
    },
    setLocale(next: 'en' | 'fa') {
      locale = next;
    },
    setSimulateDoubtful(next: boolean) {
      simulateDoubtful = next;
    },
    setPowDifficulty(next: number) {
      powDifficulty = next;
    },
  };
}
