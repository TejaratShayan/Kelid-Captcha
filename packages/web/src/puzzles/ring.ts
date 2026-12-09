import { angleAround, TraceRecorder } from '../trace.js';
import { el, isPrimaryPress, pct, picture, type PuzzleContext, type PuzzleView } from './common.js';

const STEP = 5;
const STEP_BIG = 15;

/**
 * Concentric Ring Alignment: outer circular frame (`image`) + centered inner disc (`piece`).
 * Drag the inner disc, press arrow keys, or tap the Left/Right buttons until the seam aligns.
 */
export function createRingPuzzle(ctx: PuzzleContext): PuzzleView {
  const { challenge, messages: m } = ctx;
  let angle = 0;
  let disabled = false;
  let mode: 'pointer' | 'keyboard' | undefined;
  let drag: { last: number; pointerId: number } | undefined;
  let lastKeyNow = Number.NEGATIVE_INFINITY;
  const recorder = new TraceRecorder();

  const outerImg = picture(challenge, m.imageAlt);
  const innerImg = el('img', {
    ...(challenge.piece !== undefined && { src: challenge.piece }),
    alt: '',
    draggable: 'false',
    class: 'ring-inner-img',
  });
  const innerPct = pct(challenge.pieceWidth ?? challenge.width * 0.57, challenge.width);
  const innerDisc = el(
    'div',
    {
      class: 'ring-inner',
      role: 'slider',
      tabindex: 0,
      'aria-label': m.ring.handle,
      'aria-valuemin': 0,
      'aria-valuemax': 360,
      'aria-valuenow': 0,
      'data-testid': 'ring-disc',
    },
    innerImg,
  );
  innerDisc.style.width = innerPct;
  innerDisc.style.height = innerPct;

  const ringStage = el('div', { class: 'ring-stage' }, outerImg, innerDisc);

  const leftButton = el(
    'button',
    { type: 'button', class: 'btn', 'data-testid': 'ring-left' },
    `↺ ${m.rotate.left}`,
  );
  const rightButton = el(
    'button',
    { type: 'button', class: 'btn', 'data-testid': 'ring-right' },
    `${m.rotate.right} ↻`,
  );
  const element = el(
    'div',
    { class: 'puzzle ring', 'data-testid': 'puzzle-ring' },
    ringStage,
    el('div', { class: 'buttons' }, leftButton, rightButton),
  );

  const useMode = (next: 'pointer' | 'keyboard'): void => {
    if (mode !== next) {
      recorder.reset();
      lastKeyNow = Number.NEGATIVE_INFINITY;
      mode = next;
    }
  };

  function apply(next: number): void {
    angle = ((next % 360) + 360) % 360;
    innerImg.style.transform = `rotate(${angle}deg)`;
    innerDisc.setAttribute('aria-valuenow', String(Math.round(angle)));
    ctx.onChange({
      type: 'ring',
      angle: Math.round(angle * 10) / 10,
      input: mode ?? 'pointer',
      trace: recorder.snapshot(),
    });
  }

  function nudge(delta: number, now: number): void {
    if (disabled) return;
    useMode('keyboard');
    const t = Math.max(now, lastKeyNow + 1);
    lastKeyNow = t;
    const next = (((angle + delta) % 360) + 360) % 360;
    recorder.add(next, 0, t);
    apply(next);
  }

  const centreAngle = (event: PointerEvent): number => {
    const rect = ringStage.getBoundingClientRect();
    return angleAround(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      event.clientX,
      event.clientY,
    );
  };
  const record = (event: PointerEvent): void => {
    const rect = ringStage.getBoundingClientRect();
    const scale = (challenge.width || 1) / (rect.width || 1);
    recorder.add(
      (event.clientX - rect.left) * scale,
      (event.clientY - rect.top) * scale,
      event.timeStamp,
    );
  };
  const onDown = (event: PointerEvent): void => {
    if (disabled || !isPrimaryPress(event)) return;
    event.preventDefault();
    useMode('pointer');
    innerDisc.setPointerCapture?.(event.pointerId);
    drag = { last: centreAngle(event), pointerId: event.pointerId };
    record(event);
  };
  const onMove = (event: PointerEvent): void => {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    const current = centreAngle(event);
    let delta = current - drag.last;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    drag.last = current;
    record(event);
    apply(angle + delta);
  };
  const onEnd = (event: PointerEvent): void => {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    record(event);
    drag = undefined;
  };
  const onKey = (event: KeyboardEvent): void => {
    if (disabled) return;
    const step = event.shiftKey ? STEP_BIG : STEP;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      nudge(-step, event.timeStamp);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      nudge(step, event.timeStamp);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      ctx.onConfirm();
    }
  };

  innerDisc.addEventListener('pointerdown', onDown);
  innerDisc.addEventListener('pointermove', onMove);
  innerDisc.addEventListener('pointerup', onEnd);
  innerDisc.addEventListener('pointercancel', onEnd);
  innerDisc.addEventListener('keydown', onKey);
  leftButton.addEventListener('click', (event) => nudge(-STEP_BIG, event.timeStamp));
  rightButton.addEventListener('click', (event) => nudge(STEP_BIG, event.timeStamp));

  return {
    element,
    setDisabled(value) {
      disabled = value;
      leftButton.disabled = value;
      rightButton.disabled = value;
      innerDisc.setAttribute('aria-disabled', String(value));
      if (value) drag = undefined;
    },
    destroy() {
      drag = undefined;
      recorder.reset();
    },
  };
}
