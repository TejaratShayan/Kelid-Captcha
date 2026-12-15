import { describe, expect, it } from 'vitest';
import { humanDrag, humanTaps, linearScript } from './trace-fixtures.js';
import { checkTrace, TRACE_LIMITS } from '../src/puzzle/trace-check.js';

/** The piece rests at (6, 206) and is dropped at (x, y); a hand holds it near its middle. */
const PIECE = { size: 70, startX: 6, startY: 206 };
const slider = (trace: ReturnType<typeof humanDrag> | undefined, x = 180, y = 60) =>
  checkTrace({ type: 'slider', input: 'pointer', trace, x, y, piece: PIECE });
/** A 2D drag from the tray to the middle of the piece at its answer position. */
const drag = (options: { seed?: number; durationMs?: number } = {}) =>
  humanDrag(30, 215, { fromY: 230, toY: 95, ...options });

describe('behaviour check of the interaction trace', () => {
  it('accepts a human-like drag (several speeds, jitter, irregular timing)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(slider(drag({ seed, durationMs: 600 + seed * 150 }))).toBeNull();
    }
  });

  it('accepts a human-like circular motion for the rotate puzzle', () => {
    const arc = humanDrag(0, 100, { seed: 9, durationMs: 1100 }).map((sample) => ({
      ...sample,
      x: 100 + 60 * Math.cos(sample.x / 50),
      y: 100 + 60 * Math.sin(sample.x / 50),
    }));
    expect(checkTrace({ type: 'rotate', input: 'pointer', trace: arc })).toBeNull();
  });

  it('rejects an absent trace', () => {
    expect(slider(undefined)).toBe('no-trace');
  });

  it('rejects too few samples and zero duration', () => {
    expect(
      slider([
        { t: 0, x: 8, y: 80 },
        { t: 5, x: 188, y: 80 },
      ]),
    ).toBe('too-few-samples');
    const instant = Array.from({ length: 12 }, (_, i) => ({ t: 0, x: i * 10, y: 80 + i }));
    expect(slider(instant)).toBe('too-fast');
  });

  it('rejects a constant-velocity script even with a little y noise', () => {
    const noisy = linearScript(30, 215).map((sample, i) => ({
      ...sample,
      y: 230 - i * 6.75 + (i % 3),
    }));
    expect(slider(noisy)).toBe('constant-speed');
  });

  it('rejects perfectly regular sampling and a ruler-straight line', () => {
    const eased = drag({ seed: 2 });
    const metronome = eased.map((sample, index) => ({ ...sample, t: index * 16 }));
    expect(slider(metronome)).toBe('metronome');
    const first = eased[0] as { x: number; y: number };
    const last = eased[eased.length - 1] as { x: number; y: number };
    const ruler = eased.map((sample) => {
      const progress = (sample.x - first.x) / (last.x - first.x);
      return { ...sample, y: first.y + (last.y - first.y) * progress };
    });
    expect(slider(ruler)).toBe('ruler-line');
  });

  it('rejects impossible speed and teleporting', () => {
    const fast = drag({ seed: 3 });
    fast[5] = { ...(fast[5] as { t: number; y: number }), x: 4000 };
    expect(slider(fast)).toBe('impossible-speed');
    const jump = drag({ seed: 3 }).map((sample, i) =>
      i === 6 ? { ...sample, t: (drag({ seed: 3 })[5] as { t: number }).t, x: 3000 } : sample,
    );
    expect(['teleport', 'impossible-speed']).toContain(slider(jump));
  });

  it('rejects time running backwards and a path that never reaches the answer', () => {
    const backwards = drag({ seed: 4 });
    backwards[10] = { ...(backwards[10] as { x: number; y: number }), t: 1 };
    expect(slider(backwards)).toBe('time-goes-backwards');
    expect(slider(humanDrag(8, 40, { seed: 4, fromY: 230, toY: 200 }), 250)).toBe(
      'path-does-not-reach-answer',
    );
    // Reaches the right x but ends far above the piece's box (a different y).
    expect(slider(humanDrag(30, 215, { seed: 4, fromY: 230, toY: 20 }))).toBe(
      'path-does-not-reach-answer',
    );
  });

  describe('icons', () => {
    const points = [
      { x: 60, y: 90 },
      { x: 200, y: 120 },
      { x: 130, y: 170 },
    ];
    it('accepts taps with human gaps that match the answer', () => {
      expect(
        checkTrace({ type: 'icons', input: 'pointer', trace: humanTaps(points), taps: points }),
      ).toBeNull();
    });
    it('rejects instant, metronome and mismatching taps', () => {
      const instant = points.map((p) => ({ t: 0, ...p }));
      expect(checkTrace({ type: 'icons', input: 'pointer', trace: instant, taps: points })).toBe(
        'taps-too-fast',
      );
      const metronome = points.map((p, i) => ({ t: 1000 + i * 500, ...p }));
      expect(checkTrace({ type: 'icons', input: 'pointer', trace: metronome, taps: points })).toBe(
        'metronome',
      );
      expect(
        checkTrace({
          type: 'icons',
          input: 'pointer',
          trace: humanTaps(points),
          taps: points.slice().reverse(),
        }),
      ).toBe('taps-and-trace-differ');
    });
  });

  describe('link puzzles (swap, pair, shadow)', () => {
    const from = { x: 62, y: 72 };
    const to = { x: 278, y: 178 };
    const dragged = (seed = 5) => {
      const trace = humanDrag(from.x, to.x, { seed, fromY: from.y, toY: to.y, durationMs: 1000 });
      const first = trace[0] as { x: number; y: number };
      const last = trace[trace.length - 1] as { x: number; y: number };
      return { trace, taps: [first, last] };
    };
    const link = (type: 'swap' | 'pair' | 'shadow', input: ReturnType<typeof dragged>) =>
      checkTrace({ type, input: 'pointer', trace: input.trace, taps: input.taps });

    it('accepts a human drag from the first point to the second', () => {
      for (const type of ['swap', 'pair', 'shadow'] as const) {
        for (const seed of [1, 2, 3]) expect(link(type, dragged(seed))).toBeNull();
      }
    });

    it('accepts two separate taps a moment apart and rejects instant ones', () => {
      const trace = [
        { t: 0, ...from },
        { t: 900, ...to },
      ];
      expect(checkTrace({ type: 'pair', input: 'pointer', trace, taps: [from, to] })).toBeNull();
      const instant = [
        { t: 0, ...from },
        { t: 40, ...to },
      ];
      expect(checkTrace({ type: 'pair', input: 'pointer', trace: instant, taps: [from, to] })).toBe(
        'taps-too-fast',
      );
      expect(checkTrace({ type: 'pair', input: 'pointer', trace, taps: [to, from] })).toBe(
        'taps-and-trace-differ',
      );
    });

    it('rejects scripted drags and traces that do not lead to the claimed points', () => {
      const good = dragged();
      expect(link('swap', { ...good, trace: undefined as never })).toBe('no-trace');
      const script = linearScript(from.x, to.x).map((sample, i) => ({
        ...sample,
        y: from.y + i * 5 + (i % 3),
      }));
      const scripted = {
        trace: script,
        taps: [script[0], script[script.length - 1]] as { x: number; y: number }[],
      };
      expect(link('shadow', scripted)).toBe('constant-speed');
      // Starts somewhere else than the first point / ends somewhere else than the second.
      expect(link('shadow', { ...good, taps: [{ x: 300, y: 20 }, good.taps[1] as never] })).toBe(
        'path-does-not-reach-answer',
      );
      expect(link('shadow', { ...good, taps: [good.taps[0] as never, { x: 10, y: 10 }] })).toBe(
        'path-does-not-reach-answer',
      );
      // Only one point sent.
      expect(link('swap', { ...good, taps: [good.taps[0] as never] })).toBe(
        'taps-and-trace-differ',
      );
      // Too few samples for a drag but not a two-tap trace.
      expect(link('swap', { trace: good.trace.slice(0, 4), taps: good.taps })).toBe(
        'too-few-samples',
      );
    });

    it('accepts key presses that end at the second point', () => {
      const keys = [20, 60, 100, 140, 180].map((x, i) => ({ t: 200 + i * 130, x, y: 50 + i * 20 }));
      const second = keys[4] as { x: number; y: number };
      const base = { type: 'swap', input: 'keyboard', trace: keys } as const;
      expect(checkTrace({ ...base, taps: [keys[1] as never, second] })).toBeNull();
      expect(checkTrace({ ...base, taps: [keys[1] as never, { x: 0, y: 0 }] })).toBe(
        'path-does-not-reach-answer',
      );
      const burst = keys.map((p) => ({ ...p, t: 5 }));
      expect(checkTrace({ ...base, trace: burst, taps: [keys[1] as never, second] })).toBe(
        'too-fast',
      );
    });
  });

  describe('keyboard', () => {
    it('accepts a few spaced key presses ending at the answer and rejects an instant burst', () => {
      const presses = [20, 60, 100, 140, 180].map((x, i) => ({
        t: 200 + i * 130,
        x,
        y: 200 - i * 35,
      }));
      const keys = { type: 'slider', input: 'keyboard', x: 180, y: 60 } as const;
      expect(checkTrace({ ...keys, trace: presses })).toBeNull();
      const burst = presses.map((p) => ({ ...p, t: 5 }));
      expect(checkTrace({ ...keys, trace: burst })).toBe('too-fast');
      expect(checkTrace({ ...keys, trace: presses, x: 120 })).toBe('path-does-not-reach-answer');
      expect(checkTrace({ ...keys, trace: presses, y: 100 })).toBe('path-does-not-reach-answer');
    });
  });
});

describe('trace check hardening', () => {
  const keys = (xs: number[]) =>
    xs.map((x, index) => ({ t: 400 * (index + 1) + (index % 3) * 37, x, y: 0 }));

  it('refuses non-finite, negative and oversized samples', () => {
    const base = drag({ seed: 2 });
    const nan = [...base.slice(0, 5), { t: Number.NaN, x: 50, y: 50 }, ...base.slice(5)];
    expect(slider(nan)).toBe('invalid-sample');
    const infinite = [...base.slice(0, 5), { t: 300, x: Infinity, y: 50 }, ...base.slice(5)];
    expect(slider(infinite)).toBe('invalid-sample');
    expect(slider(base.map((s) => ({ ...s, t: s.t - 100 })))).toBe('invalid-sample');
    const many = Array.from({ length: 401 }, (_, index) => ({ t: index * 20, x: index, y: 0 }));
    expect(slider(many)).toBe('too-many-samples');
  });

  it('ties a key trace to the claimed rotate, ring and scale answer', () => {
    const rotate = (angle: number) =>
      checkTrace({
        type: 'rotate',
        input: 'keyboard',
        trace: keys([20, 35, 50, 65, 80, 95, 110, 120.4]),
        angle,
      });
    expect(rotate(120.4)).toBeNull();
    expect(rotate(300)).toBe('path-does-not-reach-answer');
    // The seam: 359.8 and 0.2 are 0.4 degrees apart.
    expect(
      checkTrace({ type: 'ring', input: 'keyboard', trace: keys([350, 355, 359.8]), angle: 0.2 }),
    ).toBeNull();
    const scale = (value: number) =>
      checkTrace({ type: 'scale', input: 'keyboard', trace: keys([100, 90, 70]), scale: value });
    expect(scale(0.7)).toBeNull();
    expect(scale(1.3)).toBe('path-does-not-reach-answer');
  });

  it('wants exactly one sample for the single tap of the odd puzzle', () => {
    const tap = { x: 120, y: 90 };
    const base = { type: 'odd', input: 'pointer', taps: [tap] } as const;
    expect(checkTrace({ ...base, trace: [{ t: 900, ...tap }] })).toBeNull();
    expect(
      checkTrace({
        ...base,
        trace: [
          { t: 100, x: 5, y: 5 },
          { t: 900, ...tap },
        ],
      }),
    ).toBe('taps-and-trace-differ');
  });

  it('is a speed bump, not a wall: a noisy curved synthetic drag with a bell speed profile passes', () => {
    // Documents the known limit (see the header of trace-check.ts): the check cannot tell a
    // careful forgery from a hand; the other layers (risk, PoW, attempt limits) carry that load.
    const forged = Array.from({ length: 40 }, (_, index) => {
      const u = index / 39;
      const ease = u * u * (3 - 2 * u);
      return {
        t: Math.round(u * 900 + (index % 3)),
        x: 30 + 185 * ease + Math.sin(index * 1.7) * 0.9,
        y: 230 - 135 * ease + Math.sin(index * 0.7) * 3,
      };
    });
    expect(slider(forged)).toBeNull();
  });
});

describe('empty traces with the minimum sample limits set to 0', () => {
  it('report too-few-samples instead of throwing', () => {
    const limits = { ...TRACE_LIMITS, minDragSamples: 0, minKeySamples: 0, minCheckboxSamples: 0 };
    const empty = [] as const;
    expect(checkTrace({ type: 'rotate', input: 'pointer', trace: empty, angle: 0 }, limits)).toBe(
      'too-few-samples',
    );
    expect(checkTrace({ type: 'slider', input: 'pointer', trace: empty, x: 1, y: 1 }, limits)).toBe(
      'too-few-samples',
    );
    expect(checkTrace({ type: 'rotate', input: 'keyboard', trace: empty, angle: 0 }, limits)).toBe(
      'too-few-samples',
    );
    expect(
      checkTrace(
        { type: 'checkbox', input: 'pointer', trace: empty, click: { x: 1, y: 1 }, elapsedMs: 500 },
        limits,
      ),
    ).toBe('too-few-samples');
  });
});
