import type { Messages } from '../i18n.js';
import { TraceRecorder } from '../trace.js';
import type { CheckboxAnswer } from '../types.js';
import { el, type PuzzleView } from './common.js';

export interface CheckboxContext {
  readonly messages: Messages;
  /** For the percentage (e.g. Persian digits in `fa`). */
  readonly locale: string;
  /** The element whose pointer moves are recorded as the approach to the box. */
  readonly host: HTMLElement;
  /** The box was activated (once): the answer is complete. */
  readonly onActivate: (answer: CheckboxAnswer) => void;
}

/** The server accepts boxes of this size (CSS pixels); the reported size is kept inside it. */
const BOX_MIN = 8;
const BOX_MAX = 600;

let counter = 0;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));
const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * The "I'm not a robot" box: one focusable `role="checkbox"` control (a click, a tap, Space or
 * Enter activates it). It records what the server weighs: the pointer's approach (pointer moves
 * over the widget, relative to the box), where the box was hit, how it was operated and how long
 * it had been on screen. Activation is one-shot: a second click does nothing.
 */
/** How much of the pointer's recent path is kept as the approach to the box. */
const APPROACH_WINDOW_MS = 2000;
const APPROACH_MAX_SAMPLES = 200;
/**
 * The ring fills over at least this long (never ahead of the real progress), so a proof of work
 * that ends in a few milliseconds still reads as a short, smooth "checking" instead of a flicker.
 * It never delays the box: a click is taken at any time.
 */
const MIN_SWEEP_MS = 900;

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag: string, attrs: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function checkmarkSvg(): SVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24',
    class: 'cb-check-svg',
    'aria-hidden': 'true',
    'data-testid': 'checkbox-check',
  });
  svg.append(
    svgEl('path', {
      d: 'M5 12.5l4.5 4.5L19 7.5',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '3',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
  );
  return svg;
}

function brandBadge(locale: string): HTMLElement {
  const isFa = locale.toLowerCase().startsWith('fa');
  const icon = svgEl('svg', {
    viewBox: '0 0 24 24',
    class: 'cb-brand-icon',
    'aria-hidden': 'true',
  });
  icon.append(
    svgEl('circle', {
      cx: '8.5',
      cy: '12',
      r: '4.5',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.2',
    }),
    svgEl('path', {
      d: 'M13 12h8m-3 0v3m3-3v2.5',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.2',
      'stroke-linecap': 'round',
    }),
  );
  const name = el('span', { class: 'cb-brand-name' }, isFa ? 'کلید' : 'Kelid');
  const sub = el('span', { class: 'cb-brand-sub' }, isFa ? 'خودمیزبان' : 'Self-hosted');
  return el('div', { class: 'cb-brand', 'aria-hidden': 'true' }, icon, name, sub);
}

export function createCheckbox({
  messages,
  locale,
  host,
  onActivate,
}: CheckboxContext): PuzzleView {
  const m = messages.checkbox;
  counter += 1;
  const labelId = `kelid-cb-${counter}`;
  const mark = el('span', { class: 'cb-mark', 'aria-hidden': 'true' });
  const checkIcon = checkmarkSvg();
  // Visual only: a percentage read out many times a second would drown the live status.
  const percent = el('span', {
    class: 'cb-pct',
    'aria-hidden': 'true',
    'data-testid': 'checkbox-progress',
  });
  let format: Intl.NumberFormat;
  try {
    format = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  } catch {
    format = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 });
  }
  const status = el('span', {
    class: 'cb-status',
    role: 'status',
    'aria-live': 'polite',
    'data-testid': 'checkbox-status',
  });
  const body = el(
    'div',
    { class: 'cb-body' },
    el('span', { class: 'cb-label', id: labelId }, m.label),
    status,
  );
  const control = el(
    'div',
    {
      class: 'cb',
      role: 'checkbox',
      tabindex: '0',
      'aria-checked': 'false',
      'aria-labelledby': labelId,
      'data-testid': 'checkbox-control',
    },
    mark,
    body,
    percent,
    brandBadge(locale),
  );
  const root = el('div', { class: 'checkbox', 'data-testid': 'puzzle-checkbox' }, control);

  const recorder = new TraceRecorder();
  const shownAt = performance.now();
  let disabled = false;
  let done = false;
  let solved = false;
  let confirmed = false;
  /** Real progress of the proof of work, and what the ring shows (see MIN_SWEEP_MS). */
  let progress = 0;
  let shown = 0;
  let frame: number | undefined;
  const reduceMotion =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animate = typeof requestAnimationFrame === 'function' && !reduceMotion;
  const tick = (): void => {
    frame = undefined;
    const sweep = animate ? Math.min(1, (performance.now() - shownAt) / MIN_SWEEP_MS) : 1;
    shown = Math.min(progress, sweep);
    refresh();
    if (shown < progress && !done) frame = requestAnimationFrame(tick);
  };
  let lastPointerType = 'mouse';

  let cachedRect: DOMRect | undefined;
  let rectAt = -Infinity;
  const invalidateRect = (): void => {
    cachedRect = undefined;
  };
  const controlRect = (fresh = false): DOMRect => {
    const now = performance.now();
    if (fresh || cachedRect === undefined || now - rectAt > 150) {
      cachedRect = control.getBoundingClientRect();
      rectAt = now;
    }
    return cachedRect;
  };
  const localPoint = (
    event: { clientX: number; clientY: number },
    fresh = false,
  ): { x: number; y: number } => {
    const rect = controlRect(fresh);
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  // The approach is watched on the whole page, not only over the widget: the box fills most of
  // the widget, so a pointer coming from elsewhere would leave almost no samples there. Only the
  // most recent APPROACH_WINDOW_MS (and at most APPROACH_MAX_SAMPLES) are kept, relative to the
  // box, and nothing is recorded before the box is shown or after it was activated.
  const moves: { x: number; y: number; time: number }[] = [];
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const stopWatching = (): void => {
    doc.removeEventListener('pointermove', onMove);
    win?.removeEventListener('scroll', invalidateRect, true);
    win?.removeEventListener('resize', invalidateRect);
  };
  const onMove = (event: PointerEvent): void => {
    // A finger leaves no hover path; only a mouse or pen approaches the box.
    if (disabled || done || event.pointerType === 'touch') return;
    const point = localPoint(event);
    // The server accepts sample coordinates in [-1000, 4000] only (relative to the box); a pointer
    // farther away on a large screen is not part of the approach anyway.
    if (point.x < -1000 || point.y < -1000 || point.x > 4000 || point.y > 4000) return;
    moves.push({ x: point.x, y: point.y, time: event.timeStamp });
    const oldest = event.timeStamp - APPROACH_WINDOW_MS;
    let drop = 0;
    while (
      moves.length - drop > APPROACH_MAX_SAMPLES ||
      (drop < moves.length && (moves[drop] as { time: number }).time < oldest)
    ) {
      drop += 1;
    }
    if (drop > 0) moves.splice(0, drop);
  };

  function activate(
    input: CheckboxAnswer['input'],
    point: { x: number; y: number } | undefined,
    time: number,
  ): void {
    if (disabled || done) return;
    done = true;
    stopWatching();
    const rect = controlRect(true);
    const width = clamp(Math.round(rect.width), BOX_MIN, BOX_MAX);
    const height = clamp(Math.round(rect.height), BOX_MIN, BOX_MAX);
    // A key press has no position: it counts as the middle of the box.
    const click =
      point === undefined || input === 'keyboard'
        ? { x: width / 2, y: height / 2 }
        : { x: round1(clamp(point.x, 0, width)), y: round1(clamp(point.y, 0, height)) };
    if (input === 'pointer') {
      recorder.reset();
      for (const move of moves) {
        if (move.time >= time - APPROACH_WINDOW_MS) recorder.add(move.x, move.y, move.time);
      }
      recorder.add(click.x, click.y, time);
    }
    const elapsedMs = Math.max(0, Math.round(performance.now() - shownAt));
    refresh();
    onActivate({
      type: 'checkbox',
      input,
      click,
      box: { width, height },
      elapsedMs,
      ...(input === 'pointer' && { trace: recorder.snapshot() }),
    });
  }

  function refresh(): void {
    const busy = done && !solved;
    const pending = solved && !confirmed;
    control.setAttribute('aria-checked', String(solved));
    control.setAttribute('aria-busy', String(busy));
    control.setAttribute('aria-disabled', String(disabled || done));
    control.toggleAttribute('data-pending', pending);
    control.toggleAttribute('data-confirmed', confirmed);
    // Show the green animated SVG checkmark only after the host server confirms (`element.confirm()`).
    if (confirmed) {
      if (checkIcon.parentNode !== mark) mark.replaceChildren(checkIcon);
    } else if (mark.childNodes.length > 0) {
      mark.replaceChildren();
    }
    // The ring and percentage run while the proof of work runs (it starts when the box is shown).
    const working = shown < 1 && !done && !solved;
    control.toggleAttribute('data-working', working);
    control.style.setProperty('--kelid-progress', String(shown));
    percent.textContent = working ? format.format(shown) : '';
    status.textContent = solved
      ? confirmed
        ? messages.verified
        : messages.sent
      : busy
        ? m.verifying
        : '';
  }

  control.addEventListener('pointerdown', (event) => {
    lastPointerType = event.pointerType;
  });
  control.addEventListener('click', (event) => {
    // `detail` is 0 for a click made by a keyboard or an assistive technology.
    const input =
      event.detail === 0 ? 'keyboard' : lastPointerType === 'touch' ? 'touch' : 'pointer';
    activate(input, localPoint(event, true), event.timeStamp);
  });
  control.addEventListener('keydown', (event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) activate('keyboard', undefined, event.timeStamp);
  });
  doc.addEventListener('pointermove', onMove, { passive: true });
  win?.addEventListener('scroll', invalidateRect, { passive: true, capture: true });
  win?.addEventListener('resize', invalidateRect, { passive: true });
  refresh();

  return {
    element: root,
    setDisabled(value) {
      disabled = value;
      refresh();
    },
    setProgress(value) {
      progress = Math.min(1, Math.max(0, value));
      if (frame === undefined) tick();
    },
    setSolved(value, accepted) {
      solved = value;
      confirmed = value && accepted;
      if (value && frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
      refresh();
    },
    destroy() {
      stopWatching();
      if (frame !== undefined) cancelAnimationFrame(frame);
      moves.length = 0;
      recorder.reset();
      done = true;
    },
  };
}
