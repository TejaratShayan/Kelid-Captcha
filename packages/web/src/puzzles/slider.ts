import { format } from '../i18n.js';
import { TraceRecorder } from '../trace.js';
import {
  el,
  isPrimaryPress,
  pct,
  picture,
  type PuzzleContext,
  type PuzzleView,
  toImage,
} from './common.js';

const KEY_STEP = 4;
const KEY_STEP_BIG = 16;
/** Where the piece rests and how tall the tray is (the server's layout). */
const START_MARGIN = 6;
const TRAY_PADDING = 12;

/**
 * Slider jigsaw with several holes: drag the piece anywhere in the picture and drop it onto the
 * one hole it fits. Pointer events cover mouse, pen and touch; the arrow keys move the piece in
 * both axes and Enter confirms. The geometry is physical (left to right, like the picture),
 * whatever the page direction. The answer is the piece's top-left corner in the picture's pixels.
 */
export function createSliderPuzzle(ctx: PuzzleContext): PuzzleView {
  const { challenge, messages: m } = ctx;
  const width = challenge.width;
  const pieceWidth = challenge.pieceWidth ?? 0;
  const pieceHeight = challenge.pieceHeight ?? pieceWidth;
  const stageHeight = challenge.height + pieceHeight + TRAY_PADDING;

  let position = { x: START_MARGIN, y: challenge.height + START_MARGIN };
  let disabled = false;
  let mode: 'pointer' | 'keyboard' | undefined;
  let drag: { grabX: number; grabY: number; pointerId: number } | undefined;
  let lastKeyNow = Number.NEGATIVE_INFINITY;
  const recorder = new TraceRecorder();

  const image = picture(challenge, m.imageAlt);
  image.className = 'picture';
  image.style.height = pct(challenge.height, stageHeight);
  const tray = el('div', { class: 'tray', 'aria-hidden': 'true' });
  tray.style.height = pct(pieceHeight + TRAY_PADDING, stageHeight);
  const pieceImage =
    challenge.piece === undefined
      ? null
      : el('img', { src: challenge.piece, alt: '', draggable: 'false' });
  const piece = el(
    'div',
    {
      class: 'piece',
      role: 'application',
      tabindex: 0,
      'aria-roledescription': m.slider.role,
      'aria-label': m.slider.handle,
      'aria-describedby': 'kelid-hint',
      'data-testid': 'slider-handle',
    },
    pieceImage,
  );
  const stage = el('div', { class: 'stage' }, image, tray, piece);
  stage.style.aspectRatio = `${width} / ${stageHeight}`;
  const hint = el('p', { class: 'hint', id: 'kelid-hint' }, m.slider.keys);
  const element = el(
    'div',
    { class: 'puzzle slider', 'data-testid': 'puzzle-slider' },
    stage,
    hint,
  );

  function render(): void {
    piece.style.left = pct(position.x, width);
    piece.style.top = pct(position.y, stageHeight);
    piece.style.width = pct(pieceWidth, width);
    piece.style.height = pct(pieceHeight, stageHeight);
    piece.setAttribute(
      'aria-description',
      format(m.slider.position, { x: Math.round(position.x), y: Math.round(position.y) }),
    );
    piece.setAttribute('aria-disabled', String(disabled));
  }
  render();

  /** The piece may leave the picture a little (its sprite has empty margins) but never get lost. */
  const clamp = (x: number, y: number) => ({
    x: Math.min(width - pieceWidth * 0.67, Math.max(-pieceWidth / 3, x)),
    y: Math.min(stageHeight - pieceHeight * 0.67, Math.max(-pieceHeight / 3, y)),
  });
  const useMode = (next: 'pointer' | 'keyboard'): void => {
    if (mode !== undefined && mode !== next) recorder.reset();
    mode = next;
  };
  const publish = (): void =>
    ctx.onChange({
      type: 'slider',
      x: Math.round(position.x),
      y: Math.round(position.y),
      input: mode ?? 'keyboard',
      trace: recorder.snapshot(),
    });
  const point = (event: PointerEvent) => toImage(event, stage, width, stageHeight);

  piece.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (disabled || !isPrimaryPress(event)) return;
    piece.setPointerCapture?.(event.pointerId);
    useMode('pointer');
    const p = point(event);
    drag = { grabX: p.x - position.x, grabY: p.y - position.y, pointerId: event.pointerId };
    recorder.add(p.x, p.y, event.timeStamp);
  });
  piece.addEventListener('pointermove', (event) => {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    const p = point(event);
    position = clamp(p.x - drag.grabX, p.y - drag.grabY);
    recorder.add(p.x, p.y, event.timeStamp);
    render();
  });
  const end = (event: PointerEvent): void => {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    const p = point(event);
    recorder.add(p.x, p.y, event.timeStamp);
    drag = undefined;
    publish();
  };
  piece.addEventListener('pointerup', end);
  piece.addEventListener('pointercancel', end);
  piece.addEventListener('keydown', (event) => {
    if (disabled) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      ctx.onConfirm();
      return;
    }
    const step = event.shiftKey ? KEY_STEP_BIG : KEY_STEP;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = delta[event.key];
    if (move === undefined) return;
    event.preventDefault();
    useMode('keyboard');
    // Strictly increasing key times: the server refuses equal timestamps from keys.
    const now = Math.max(event.timeStamp, lastKeyNow + 1);
    lastKeyNow = now;
    position = clamp(position.x + move[0], position.y + move[1]);
    // Keyboard samples carry the piece position itself.
    recorder.add(position.x, position.y, now);
    render();
    publish();
  });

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
