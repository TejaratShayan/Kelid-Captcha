import { MAX_TRACE_SAMPLES, type TraceSample, type KelidType } from '../types.js';
import { angleDistance } from './answer-check.js';

/**
 * Behaviour check of the interaction trace sent with a puzzle answer. It rejects traces that are
 * clearly synthetic: too few samples, no duration, impossible speed, constant velocity, a perfectly
 * straight line without any jitter, metronome timing, or a path that does not lead to the answer.
 * This catches scripted answers; it does NOT stop a solver that replays or fakes a believable
 * trace (that is slowed by the other layers, see the design notes). The returned reason is for
 * logs and metrics only: the client is only ever told "wrong".
 */
export interface TraceInput {
  /** `checkbox`: the approach of the pointer to the "I'm not a robot" box (see `checkCheckbox`). */
  readonly type: KelidType | 'checkbox';
  readonly input: 'pointer' | 'keyboard' | 'touch';
  readonly trace: readonly TraceSample[] | undefined;
  /** Slider: the claimed piece position (top-left of the sprite). */
  readonly x?: number | undefined;
  readonly y?: number | undefined;
  /** Slider: side of the piece sprite and where the piece started (the tray), image pixels. */
  readonly piece?: { readonly size: number; readonly startX: number; readonly startY: number };
  /** Icons, swap, pair, shadow: the claimed taps (the link types send exactly two: from, to). */
  readonly taps?: readonly { x: number; y: number }[] | undefined;
  /**
   * Rotate, ring: the claimed angle. Scale: the claimed multiplier. Their key traces end on the
   * state they report (angle in `x`, scale times 100 in `x`), so a trace made up for another
   * answer is caught. Optional: callers that leave them out skip that comparison.
   */
  readonly angle?: number | undefined;
  readonly scale?: number | undefined;
  /** Checkbox: where the box was activated, and how long it was on screen before that. */
  readonly click?: { readonly x: number; readonly y: number } | undefined;
  readonly elapsedMs?: number | undefined;
}

/** Largest turn of one key or button press in the widget (degrees). */
const KEY_STEP_MAX = 15.5;

export const TRACE_LIMITS = {
  minDragSamples: 8,
  minKeySamples: 3,
  minDragDurationMs: 300,
  maxDurationMs: 180_000,
  maxZeroDtRatio: 0.3,
  /** Pixels per millisecond (image pixels): ~10 000 px/s is beyond any hand. */
  maxSpeed: 10,
  maxZeroDtJump: 25,
  /** Coefficient of variation of the segment speeds below which the motion is "constant". */
  minSpeedVariation: 0.08,
  /** Largest distance of the path from the straight chord (pixels) below which it is a ruler line. */
  minLateralDeviation: 0.6,
  minPathLength: 15,
  minTapGapMs: 120,
  minTapSpanMs: 700,
  tapMatchDistance: 3,
  /** Two taps of a link puzzle (pick one place, then the other): a person needs a moment. */
  minLinkTapGapMs: 250,
  /** A link drag may start and end this far (pixels) from the claimed points: the rounding only. */
  linkEndDistance: 3,
  /** Below this distance (pixels) a pointer gesture is a tap, not a drag (client rule). */
  linkTapSlop: 12,
  /** Checkbox: the approach of the pointer inside the widget is short, so its limits are lower. */
  minCheckboxSamples: 8,
  minCheckboxDurationMs: 150,
  /** Checkbox: the approach must end this close (pixels) to where the box was clicked. */
  checkboxEndDistance: 6,
} as const;

/** The tunable limits of the trace check (every field may be overridden). */
export type TraceLimits = { -readonly [K in keyof typeof TRACE_LIMITS]: number };

/** Types answered with two points (from, to): a drag, two taps, or keys. */
const LINK_TYPES: readonly KelidType[] = ['swap', 'pair', 'shadow', 'gobang', 'keypath'];

export function checkTrace(input: TraceInput, limits: TraceLimits = TRACE_LIMITS): string | null {
  const { trace } = input;
  // A keyboard or touch activation has no pointer approach to look at (see `checkCheckbox`).
  if (input.type === 'checkbox' && input.input !== 'pointer') return null;
  if (trace === undefined) return 'no-trace';
  // Bounded work: the transport limits the length, this keeps the function safe on its own.
  if (trace.length > MAX_TRACE_SAMPLES) return 'too-many-samples';
  // NaN or infinity would make every comparison below false and so wave the trace through.
  for (const sample of trace) {
    if (!Number.isFinite(sample.t) || !Number.isFinite(sample.x) || !Number.isFinite(sample.y)) {
      return 'invalid-sample';
    }
    if (sample.t < 0) return 'invalid-sample';
  }
  for (let index = 1; index < trace.length; index += 1) {
    if ((trace[index] as TraceSample).t < (trace[index - 1] as TraceSample).t) {
      return 'time-goes-backwards';
    }
  }
  if (input.type === 'checkbox') return checkCheckbox(input, trace, limits);
  if (input.type === 'icons') return checkTaps(input, trace, limits);
  if (input.type === 'odd') return checkSingleTap(input, trace, limits);
  if (LINK_TYPES.includes(input.type)) return checkLink(input, trace, limits);
  return input.input === 'keyboard'
    ? checkKeys(input, trace, limits)
    : checkDrag(input, trace, limits);
}

/**
 * Checkbox: the samples are the pointer's approach inside the widget (relative to the box). It
 * must move like a hand (the shared motion rules, with a shorter minimum duration), end on the
 * click, and not outlast the time the box was on screen. Like the puzzles, a believable synthetic
 * approach passes: this only catches a script that did not bother.
 */
function checkCheckbox(
  input: TraceInput,
  trace: readonly TraceSample[],
  limits: TraceLimits,
): string | null {
  const { click } = input;
  if (click === undefined) return 'no-click';
  if (trace.length === 0 || trace.length < limits.minCheckboxSamples) return 'too-few-samples';
  const finding = checkMotion(trace, {
    ...limits,
    minDragSamples: limits.minCheckboxSamples,
    minDragDurationMs: limits.minCheckboxDurationMs,
  });
  if (finding !== null) return finding;
  const first = trace[0] as TraceSample;
  const last = trace[trace.length - 1] as TraceSample;
  if (Math.hypot(last.x - click.x, last.y - click.y) > limits.checkboxEndDistance) {
    return 'path-does-not-reach-answer';
  }
  // Samples are timed from the first one, so the approach cannot be longer than the view time.
  if (input.elapsedMs !== undefined && last.t - first.t > input.elapsedMs + 50) {
    return 'trace-longer-than-view';
  }
  return null;
}

function checkSingleTap(
  input: TraceInput,
  trace: readonly TraceSample[],
  limits: TraceLimits,
): string | null {
  const taps = input.taps ?? [];
  // One tap, one sample: the widget records exactly the tap, so extra samples are made up.
  if (taps.length !== 1 || trace.length !== 1) return 'taps-and-trace-differ';
  const tap = taps[0]!;
  const last = trace[trace.length - 1]!;
  if (Math.hypot(tap.x - last.x, tap.y - last.y) > limits.tapMatchDistance) {
    return 'taps-and-trace-differ';
  }
  return null;
}

function checkDrag(
  input: TraceInput,
  trace: readonly TraceSample[],
  limits: TraceLimits,
): string | null {
  const finding = checkMotion(trace, limits);
  if (finding !== null) return finding;
  const last = trace[trace.length - 1] as TraceSample;
  const path = pathLength(trace);
  if (input.type === 'slider' && input.x !== undefined && input.y !== undefined) {
    const { piece } = input;
    // The pointer ends on the piece it dragged: inside the sprite box at the claimed position.
    const size = piece?.size ?? 0;
    if (
      last.x < input.x - 8 ||
      last.x > input.x + size + 8 ||
      last.y < input.y - 8 ||
      last.y > input.y + size + 8
    ) {
      return 'path-does-not-reach-answer';
    }
    // The pointer must have travelled about as far as the piece did (start to answer).
    if (piece !== undefined) {
      const needed = Math.hypot(input.x - piece.startX, input.y - piece.startY);
      if (path < needed * 0.5 - 10) return 'path-does-not-reach-answer';
    }
  }
  return null;
}

function pathLength(trace: readonly TraceSample[]): number {
  let path = 0;
  for (let index = 1; index < trace.length; index += 1) {
    const a = trace[index - 1] as TraceSample;
    const b = trace[index] as TraceSample;
    path += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return path;
}

/** Does the motion look like a hand (timing, speed, jitter)? Shared by every dragging puzzle. */
function checkMotion(trace: readonly TraceSample[], limits: TraceLimits): string | null {
  if (trace.length === 0 || trace.length < limits.minDragSamples) return 'too-few-samples';
  const first = trace[0] as TraceSample;
  const last = trace[trace.length - 1] as TraceSample;
  const duration = last.t - first.t;
  if (duration < limits.minDragDurationMs) return 'too-fast';
  if (duration > limits.maxDurationMs) return 'too-slow';

  const speeds: number[] = [];
  const gaps: number[] = [];
  let zeroDt = 0;
  let path = 0;
  for (let index = 1; index < trace.length; index += 1) {
    const a = trace[index - 1] as TraceSample;
    const b = trace[index] as TraceSample;
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const dt = b.t - a.t;
    path += distance;
    gaps.push(dt);
    if (dt === 0) {
      zeroDt += 1;
      if (distance > limits.maxZeroDtJump) return 'teleport';
      continue;
    }
    const speed = distance / dt;
    if (speed > limits.maxSpeed) return 'impossible-speed';
    if (distance > 0) speeds.push(speed);
  }
  if (zeroDt / (trace.length - 1) > limits.maxZeroDtRatio) return 'zero-intervals';
  if (path < limits.minPathLength) return 'no-movement';
  if (speeds.length >= 4 && variation(speeds) < limits.minSpeedVariation) return 'constant-speed';
  if (trace.length >= 12 && variation(gaps) === 0) return 'metronome';
  if (lateralDeviation(trace) < limits.minLateralDeviation) return 'ruler-line';

  return null;
}

function checkKeys(
  input: TraceInput,
  trace: readonly TraceSample[],
  limits: TraceLimits,
): string | null {
  if (trace.length === 0 || trace.length < limits.minKeySamples) return 'too-few-samples';
  const first = trace[0] as TraceSample;
  const last = trace[trace.length - 1] as TraceSample;
  if (last.t - first.t < limits.minDragDurationMs) return 'too-fast';
  if (last.t - first.t > limits.maxDurationMs) return 'too-slow';
  for (let index = 1; index < trace.length; index += 1) {
    if ((trace[index] as TraceSample).t === (trace[index - 1] as TraceSample).t) {
      return 'zero-intervals';
    }
  }
  // Keyboard samples carry the piece position (x, y): the last one is the answer.
  if (
    input.type === 'slider' &&
    input.x !== undefined &&
    input.y !== undefined &&
    Math.hypot(last.x - input.x, last.y - input.y) > 3
  ) {
    return 'path-does-not-reach-answer';
  }
  // No fixed-interval ("metronome") rule for keys: a held arrow key auto-repeats at a constant
  // rate, and timestamps are whole ms (100 ms under Firefox's resistFingerprinting), so it would
  // refuse real people while a script only needs to add jitter. The step, count and end-state
  // rules below are what tie a key trace to the answer.
  if (input.type === 'rotate' || input.type === 'ring') {
    // Every key press turns by at most KEY_STEP_MAX degrees, from upright at the start.
    for (let index = 1; index < trace.length; index += 1) {
      const step = angleDistance(
        (trace[index] as TraceSample).x,
        (trace[index - 1] as TraceSample).x,
      );
      if (step > KEY_STEP_MAX) return 'impossible-speed';
    }
    if (input.angle !== undefined) {
      if (angleDistance(last.x, input.angle) > 0.5) return 'path-does-not-reach-answer';
      // Fewer presses than the distance needs: the trace was cut or made up.
      if (trace.length < Math.floor(angleDistance(input.angle, 0) / KEY_STEP_MAX)) {
        return 'too-few-samples';
      }
    }
  }
  if (
    input.type === 'scale' &&
    input.scale !== undefined &&
    Math.abs(last.x - input.scale * 100) > 1
  ) {
    return 'path-does-not-reach-answer';
  }
  return null;
}

/**
 * Swap, pair, shadow: two points, made by one drag (grab, move, drop), by two separate taps, or
 * with the keys. The trace must lead exactly to the claimed points, so a script that only posts
 * the two coordinates has nothing believable to send.
 */
function checkLink(
  input: TraceInput,
  trace: readonly TraceSample[],
  limits: TraceLimits,
): string | null {
  const taps = input.taps ?? [];
  if (taps.length !== 2) return 'taps-and-trace-differ';
  const [from, to] = taps as [{ x: number; y: number }, { x: number; y: number }];
  const first = trace[0];
  const last = trace[trace.length - 1];
  if (first === undefined || last === undefined) return 'too-few-samples';
  const at = (sample: TraceSample, tap: { x: number; y: number }): boolean =>
    Math.hypot(sample.x - tap.x, sample.y - tap.y) <= limits.linkEndDistance;

  if (input.input === 'keyboard') {
    const finding = checkKeys(input, trace, limits);
    if (finding !== null) return finding;
    return at(last, to) ? null : 'path-does-not-reach-answer';
  }
  if (trace.length === 2) {
    // Two separate taps.
    if (!at(first, from) || !at(last, to)) return 'taps-and-trace-differ';
    const gap = last.t - first.t;
    if (gap < limits.minLinkTapGapMs) return 'taps-too-fast';
    return gap > limits.maxDurationMs ? 'too-slow' : null;
  }
  const finding = checkMotion(trace, limits);
  if (finding !== null) return finding;
  if (!at(first, from) || !at(last, to)) return 'path-does-not-reach-answer';
  // The pointer must have travelled about as far as from one point to the other.
  const needed = Math.hypot(to.x - from.x, to.y - from.y);
  return pathLength(trace) < needed * 0.5 - 10 ? 'path-does-not-reach-answer' : null;
}

function checkTaps(
  input: TraceInput,
  trace: readonly TraceSample[],
  limits: TraceLimits,
): string | null {
  const taps = input.taps ?? [];
  if (taps.length === 0 || trace.length !== taps.length) return 'taps-and-trace-differ';
  for (let index = 0; index < taps.length; index += 1) {
    const tap = taps[index] as { x: number; y: number };
    const sample = trace[index] as TraceSample;
    if (Math.hypot(tap.x - sample.x, tap.y - sample.y) > limits.tapMatchDistance) {
      return 'taps-and-trace-differ';
    }
  }
  const gaps: number[] = [];
  for (let index = 1; index < trace.length; index += 1) {
    const gap = (trace[index] as TraceSample).t - (trace[index - 1] as TraceSample).t;
    if (gap < limits.minTapGapMs) return 'taps-too-fast';
    gaps.push(gap);
  }
  const span = (trace[trace.length - 1] as TraceSample).t - (trace[0] as TraceSample).t;
  if (span < limits.minTapSpanMs) return 'too-fast';
  if (span > limits.maxDurationMs) return 'too-slow';
  if (gaps.length >= 2 && variation(gaps) === 0) return 'metronome';
  return null;
}

/** Standard deviation divided by the mean (0 for an empty or constant list). */
function variation(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (mean === 0) return 0;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance) / mean;
}

/** Largest distance of a sample from the straight line first -> last (path length if closed). */
function lateralDeviation(trace: readonly TraceSample[]): number {
  const a = trace[0] as TraceSample;
  const b = trace[trace.length - 1] as TraceSample;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  let widest = 0;
  for (const sample of trace) {
    const distance =
      length === 0
        ? Math.hypot(sample.x - a.x, sample.y - a.y)
        : Math.abs(dy * (sample.x - a.x) - dx * (sample.y - a.y)) / length;
    if (distance > widest) widest = distance;
  }
  return widest;
}
