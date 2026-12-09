import type { Messages } from '../i18n.js';
import { TraceRecorder } from '../trace.js';
import type { CheckboxAnswer } from '../types.js';
import { el, type PuzzleView } from './common.js';

export interface CheckboxContext {
  readonly messages: Messages;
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
export function createCheckbox({ messages, host, onActivate }: CheckboxContext): PuzzleView {
  const m = messages.checkbox;
  counter += 1;
  const labelId = `kelid-cb-${counter}`;
  const mark = el('span', { class: 'cb-mark', 'aria-hidden': 'true' });
  const status = el('span', {
    class: 'cb-status',
    role: 'status',
    'aria-live': 'polite',
    'data-testid': 'checkbox-status',
  });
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
    el('span', { class: 'cb-label', id: labelId }, m.label),
    status,
  );
  const root = el('div', { class: 'checkbox', 'data-testid': 'puzzle-checkbox' }, control);

  const recorder = new TraceRecorder();
  const shownAt = performance.now();
  let disabled = false;
  let done = false;
  let solved = false;
  let confirmed = false;
  let lastPointerType = 'mouse';

  const localPoint = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
    const rect = control.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onMove = (event: PointerEvent): void => {
    // A finger leaves no hover path; only a mouse or pen approaches the box.
    if (disabled || done || event.pointerType === 'touch') return;
    const point = localPoint(event);
    recorder.add(point.x, point.y, event.timeStamp);
  };

  function activate(
    input: CheckboxAnswer['input'],
    point: { x: number; y: number } | undefined,
    time: number,
  ): void {
    if (disabled || done) return;
    done = true;
    const rect = control.getBoundingClientRect();
    const width = clamp(Math.round(rect.width), BOX_MIN, BOX_MAX);
    const height = clamp(Math.round(rect.height), BOX_MIN, BOX_MAX);
    // A key press has no position: it counts as the middle of the box.
    const click =
      point === undefined || input === 'keyboard'
        ? { x: width / 2, y: height / 2 }
        : { x: round1(clamp(point.x, 0, width)), y: round1(clamp(point.y, 0, height)) };
    if (input === 'pointer') recorder.add(click.x, click.y, time);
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
    control.setAttribute('aria-checked', String(solved));
    control.setAttribute('aria-busy', String(busy));
    control.setAttribute('aria-disabled', String(disabled || done));
    mark.textContent = solved ? '✓' : '';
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
    activate(input, localPoint(event), event.timeStamp);
  });
  control.addEventListener('keydown', (event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) activate('keyboard', undefined, event.timeStamp);
  });
  host.addEventListener('pointermove', onMove);
  refresh();

  return {
    element: root,
    setDisabled(value) {
      disabled = value;
      refresh();
    },
    setSolved(value, accepted) {
      solved = value;
      confirmed = value && accepted;
      refresh();
    },
    destroy() {
      host.removeEventListener('pointermove', onMove);
      recorder.reset();
      done = true;
    },
  };
}
