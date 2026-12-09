import { angleAround, TraceRecorder } from '../trace.js';
import { el, isPrimaryPress, picture, type PuzzleContext, type PuzzleView } from './common.js';

const STEP = 5;
const STEP_BIG = 15;

/**
 * Rotate: turn the picture upright by dragging it around its centre, with the arrow keys or with
 * the two buttons. The answer is the clockwise angle applied (0-360). The picture is clipped to a
 * circle, so no edge reveals its orientation.
 */
export function createRotatePuzzle(ctx: PuzzleContext): PuzzleView {
  const { challenge, messages: m } = ctx;
  let angle = 0;
  let disabled = false;
  let mode: 'pointer' | 'keyboard' | undefined;
  let drag: { last: number; pointerId: number } | undefined;
  let lastKeyNow = Number.NEGATIVE_INFINITY;
  const recorder = new TraceRecorder();

  const image = picture(challenge, m.imageAlt);
  const disc = el(
    'div',
    {
      class: 'disc',
      role: 'slider',
      tabindex: 0,
      'aria-label': m.rotate.handle,
      'aria-valuemin': 0,
      'aria-valuemax': 360,
      'data-testid': 'rotate-disc',
    },
    image,
  );
  const left = el(
    'button',
    { type: 'button', class: 'btn', 'data-testid': 'rotate-left' },
    `⟲ ${m.rotate.left}`,
  );
  const right = el(
    'button',
    { type: 'button', class: 'btn', 'data-testid': 'rotate-right' },
    `${m.rotate.right} ⟳`,
  );
  const element = el(
    'div',
    { class: 'puzzle rotate', 'data-testid': 'puzzle-rotate' },
    disc,
    el('div', { class: 'buttons' }, left, right),
  );

  const normalised = (): number => ((angle % 360) + 360) % 360;
  function render(): void {
    image.style.transform = `rotate(${angle}deg)`;
    disc.setAttribute('aria-valuenow', String(Math.round(normalised())));
    disc.setAttribute('aria-disabled', String(disabled));
    left.disabled = disabled;
    right.disabled = disabled;
  }
  render();

  const useMode = (next: 'pointer' | 'keyboard'): void => {
    if (mode !== undefined && mode !== next) recorder.reset();
    mode = next;
  };
  const publish = (): void =>
    ctx.onChange({
      type: 'rotate',
      angle: Math.round(normalised() * 10) / 10,
      input: mode ?? 'keyboard',
      trace: recorder.snapshot(),
    });
  const pointerAngle = (event: PointerEvent): number => {
    const rect = disc.getBoundingClientRect();
    return angleAround(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      event.clientX,
      event.clientY,
    );
  };
  const record = (event: PointerEvent): void => {
    const rect = disc.getBoundingClientRect();
    const scale = (challenge.width || 1) / (rect.width || 1);
    recorder.add(
      (event.clientX - rect.left) * scale,
      (event.clientY - rect.top) * scale,
      event.timeStamp,
    );
  };
  const turn = (by: number, timestamp: number): void => {
    if (disabled) return;
    useMode('keyboard');
    // Strictly increasing key/button times: the server refuses equal timestamps from keys.
    const now = Math.max(timestamp, lastKeyNow + 1);
    lastKeyNow = now;
    angle += by;
    recorder.add(normalised(), 0, now);
    render();
    publish();
  };

  disc.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (disabled || !isPrimaryPress(event)) return;
    disc.setPointerCapture?.(event.pointerId);
    useMode('pointer');
    drag = { last: pointerAngle(event), pointerId: event.pointerId };
    record(event);
  });
  disc.addEventListener('pointermove', (event) => {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    const now = pointerAngle(event);
    // Accumulate small steps, so crossing the +-180 degree seam never jumps.
    let delta = now - drag.last;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    angle += delta;
    drag.last = now;
    record(event);
    render();
  });
  const end = (event: PointerEvent): void => {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    record(event);
    drag = undefined;
    publish();
  };
  disc.addEventListener('pointerup', end);
  disc.addEventListener('pointercancel', end);
  disc.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!disabled) ctx.onConfirm();
      return;
    }
    const step = event.shiftKey ? STEP_BIG : STEP;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') turn(step, event.timeStamp);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') turn(-step, event.timeStamp);
    else return;
    event.preventDefault();
  });
  left.addEventListener('click', (event) => turn(-STEP_BIG, event.timeStamp));
  right.addEventListener('click', (event) => turn(STEP_BIG, event.timeStamp));

  return {
    element,
    setDisabled(next) {
      disabled = next;
      if (next) drag = undefined;
      render();
    },
    destroy() {
      drag = undefined;
      recorder.reset();
    },
  };
}
