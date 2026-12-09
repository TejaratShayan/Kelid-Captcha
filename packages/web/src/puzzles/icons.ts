import { format } from '../i18n.js';
import { TraceRecorder } from '../trace.js';
import {
  el,
  isPrimaryPress,
  pct,
  picture,
  type PuzzleContext,
  type PuzzleView,
  round1,
  toImage,
} from './common.js';

const KEY_STEP = 8;
const KEY_STEP_BIG = 32;

/**
 * Ordered icon click: tap the shapes in the order the strip at the top of the picture shows them
 * (the prompt is part of the picture itself). Keyboard: arrow keys move a cursor over the picture,
 * Enter or Space taps at the cursor, Backspace undoes. The answer is the taps in order.
 */
export function createIconsPuzzle(ctx: PuzzleContext): PuzzleView {
  const { challenge, messages: m } = ctx;
  const { width, height } = challenge;
  const type = challenge.type as 'icons' | 'odd';
  const count = challenge.count ?? (type === 'odd' ? 1 : 3);
  const texts = m[type];
  let taps: { x: number; y: number }[] = [];
  let cursor = { x: width / 2, y: height / 2 };
  let focused = false;
  let disabled = false;
  let usedPointer = false;
  const recorder = new TraceRecorder();

  const stage = el(
    'div',
    {
      class: 'stage',
      tabindex: 0,
      role: 'group',
      'aria-label': texts.stage,
      'aria-describedby': 'kelid-hint',
      'data-testid': 'icons-stage',
    },
    picture(challenge, m.imageAlt),
  );
  const progress = el('span', {
    class: 'progress',
    'aria-live': 'polite',
    'data-testid': 'icons-progress',
  });
  const undoButton = el(
    'button',
    { type: 'button', class: 'btn', 'data-testid': 'icons-undo' },
    m.icons.undo,
  );
  const element = el(
    'div',
    { class: `puzzle ${type}`, 'data-testid': `puzzle-${type}` },
    stage,
    el('div', { class: 'row' }, progress, undoButton),
    el('p', { class: 'hint', id: 'kelid-hint' }, texts.keys),
  );

  function render(): void {
    for (const old of stage.querySelectorAll('.mark, .cursor')) old.remove();
    taps.forEach((tap, index) => {
      const mark = el('span', { class: 'mark', 'aria-hidden': 'true' }, String(index + 1));
      mark.style.left = pct(tap.x, width);
      mark.style.top = pct(tap.y, height);
      stage.append(mark);
    });
    if (focused) {
      const marker = el('span', { class: 'cursor', 'aria-hidden': 'true' });
      marker.style.left = pct(cursor.x, width);
      marker.style.top = pct(cursor.y, height);
      stage.append(marker);
    }
    progress.textContent = format(m.icons.progress, { done: taps.length, count });
    undoButton.disabled = disabled || taps.length === 0;
  }
  render();

  const publish = (): void =>
    ctx.onChange(
      taps.length === count
        ? {
            type,
            taps: taps.map((tap) => ({ ...tap })),
            input: usedPointer ? 'pointer' : 'keyboard',
            trace: recorder.snapshot(),
          }
        : undefined,
    );
  const add = (x: number, y: number, now: number): void => {
    if (disabled) return;
    const tap = { x: round1(x), y: round1(y) };
    if (count === 1) {
      taps = [tap];
      recorder.reset();
      recorder.add(tap.x, tap.y, now);
    } else {
      if (taps.length >= count) return;
      taps = [...taps, tap];
      recorder.add(tap.x, tap.y, now);
    }
    render();
    publish();
  };
  const undo = (): void => {
    if (disabled || taps.length === 0) return;
    taps = taps.slice(0, -1);
    recorder.pop();
    render();
    publish();
  };

  stage.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (!isPrimaryPress(event)) return;
    usedPointer = true;
    const p = toImage(event, stage, width, height);
    add(p.x, p.y, event.timeStamp);
  });
  stage.addEventListener('focus', () => ((focused = true), render()));
  stage.addEventListener('blur', () => ((focused = false), render()));
  stage.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? KEY_STEP_BIG : KEY_STEP;
    const move = (dx: number, dy: number): void => {
      cursor = {
        x: Math.min(width, Math.max(0, cursor.x + dx)),
        y: Math.min(height, Math.max(0, cursor.y + dy)),
      };
      render();
    };
    if (event.key === 'ArrowRight') move(step, 0);
    else if (event.key === 'ArrowLeft') move(-step, 0);
    else if (event.key === 'ArrowUp') move(0, -step);
    else if (event.key === 'ArrowDown') move(0, step);
    else if (event.key === 'Enter' || event.key === ' ') add(cursor.x, cursor.y, event.timeStamp);
    else if (event.key === 'Backspace') undo();
    else return;
    event.preventDefault();
  });
  undoButton.addEventListener('click', undo);

  return {
    element,
    setDisabled(next) {
      disabled = next;
      render();
    },
    destroy() {
      recorder.reset();
    },
  };
}
