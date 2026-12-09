import { TraceRecorder } from '../trace.js';
import { el, pct, picture, type PuzzleContext, type PuzzleView } from './common.js';

const MIN_SCALE = 0.45;
const MAX_SCALE = 1.6;
const STEP_BTN = 0.06;

/**
 * Scale Match: resize the centred piece sprite with the slider (or -/+ buttons / arrow keys)
 * until it matches the dark silhouette in the picture.
 */
export function createScalePuzzle(ctx: PuzzleContext): PuzzleView {
  const { challenge, messages: m } = ctx;
  let scale = 1.0;
  let disabled = false;
  let lastNow = Number.NEGATIVE_INFINITY;
  const recorder = new TraceRecorder();

  const pieceImg = el('img', {
    ...(challenge.piece !== undefined && { src: challenge.piece }),
    alt: '',
    draggable: 'false',
    class: 'scale-piece',
    'data-testid': 'scale-piece',
  });
  pieceImg.style.width = pct(challenge.pieceWidth ?? 128, challenge.width);

  const stage = el(
    'div',
    { class: 'stage scale-stage', 'data-testid': 'scale-stage' },
    picture(challenge, m.imageAlt),
    pieceImg,
  );

  const range = el('input', {
    type: 'range',
    class: 'scale-range',
    min: String(MIN_SCALE),
    max: String(MAX_SCALE),
    step: '0.01',
    value: '1',
    'aria-label': m.scale.handle,
    'data-testid': 'scale-range',
  });

  const smallerBtn = el(
    'button',
    { type: 'button', class: 'btn', 'data-testid': 'scale-smaller', 'aria-label': m.scale.smaller },
    '−',
  );
  const biggerBtn = el(
    'button',
    { type: 'button', class: 'btn', 'data-testid': 'scale-bigger', 'aria-label': m.scale.bigger },
    '+',
  );

  const element = el(
    'div',
    { class: 'puzzle scale', 'data-testid': 'puzzle-scale' },
    stage,
    el('div', { class: 'row scale-controls' }, smallerBtn, range, biggerBtn),
  );

  function apply(next: number, now: number): void {
    scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(next * 100) / 100));
    const t = Math.max(now, lastNow + 1);
    lastNow = t;
    recorder.add(Math.round(scale * 100), 0, t);
    pieceImg.style.transform = `translate(-50%, -50%) scale(${scale})`;
    range.value = String(scale);
    ctx.onChange({
      type: 'scale',
      scale,
      // Reported as `keyboard` also for the range thumb: discrete steps, strictly increasing times.
      input: 'keyboard',
      trace: recorder.snapshot(),
    });
  }

  range.addEventListener('input', (event) => {
    if (disabled) return;
    apply(Number(range.value), event.timeStamp);
  });
  range.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      ctx.onConfirm();
    }
  });
  smallerBtn.addEventListener('click', (event) => {
    if (!disabled) apply(scale - STEP_BTN, event.timeStamp);
  });
  biggerBtn.addEventListener('click', (event) => {
    if (!disabled) apply(scale + STEP_BTN, event.timeStamp);
  });

  return {
    element,
    setDisabled(value) {
      disabled = value;
      range.disabled = value;
      smallerBtn.disabled = value;
      biggerBtn.disabled = value;
    },
    destroy() {
      recorder.reset();
    },
  };
}
