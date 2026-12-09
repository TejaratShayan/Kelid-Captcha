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

/** Below this distance (picture pixels) a pointer gesture is a tap, not a drag (the server's rule too). */
const TAP_SLOP = 12;
const KEY_STEP = 8;
const KEY_STEP_BIG = 32;

type Point = { x: number; y: number };

/**
 * The "link" puzzles (swap, pair, shadow): the answer is two points, "from" then "to". They are
 * made by one drag (press on the first place, move, release on the second), by two separate taps,
 * or with the keyboard (arrow keys move a cursor, Enter or Space selects, Backspace undoes). Swap
 * steps the cursor tile by tile. The answer carries the interaction trace it came from; a gesture
 * that turns out to be a tap leaves no drag samples. Nothing outlives the puzzle: a disabled or
 * destroyed puzzle drops any gesture.
 */
export function createLinkPuzzle(ctx: PuzzleContext): PuzzleView {
  const { challenge, messages: m } = ctx;
  const type = challenge.type;
  const { width, height } = challenge;
  const columns = type === 'swap' || type === 'gobang' ? (challenge.columns ?? 0) : 0;
  const rows = type === 'swap' || type === 'gobang' ? (challenge.rows ?? 0) : 0;
  const tiled = columns > 0 && rows > 0;
  const texts = m[type as 'swap' | 'pair' | 'shadow' | 'gobang' | 'keypath'];

  let points: Point[] = [];
  let ghost: { from: Point; to: Point } | undefined;
  let focused = false;
  let disabled = false;
  let mode: 'pointer' | 'keyboard' | undefined;
  let gesture: { pointerId: number; samples: { x: number; y: number; now: number }[] } | undefined;
  let lastKeyNow = Number.NEGATIVE_INFINITY;
  const recorder = new TraceRecorder();

  const tileCentre = (col: number, row: number): Point => ({
    x: ((col + 0.5) * width) / columns,
    y: ((row + 0.5) * height) / rows,
  });
  let cursor: Point = tiled
    ? tileCentre(Math.floor(columns / 2), Math.floor(rows / 2))
    : { x: width / 2, y: height / 2 };
  const tileOf = (p: Point) => ({
    col: Math.min(columns - 1, Math.max(0, Math.floor((p.x / width) * columns))),
    row: Math.min(rows - 1, Math.max(0, Math.floor((p.y / height) * rows))),
  });

  const stage = el(
    'div',
    {
      class: 'stage',
      tabindex: 0,
      role: 'group',
      'aria-label': texts.stage,
      'aria-describedby': 'kelid-hint',
      'data-testid': 'link-stage',
    },
    picture(challenge, m.imageAlt),
  );
  const progress = el('span', {
    class: 'progress',
    'aria-live': 'polite',
    'data-testid': 'link-progress',
  });
  const resetButton = el(
    'button',
    { type: 'button', class: 'btn', 'data-testid': 'link-reset' },
    m.link.reset,
  );
  const element = el(
    'div',
    { class: 'puzzle link', 'data-testid': `puzzle-${type}` },
    stage,
    el('div', { class: 'row' }, progress, resetButton),
    el('p', { class: 'hint', id: 'kelid-hint' }, texts.keys),
  );

  const tileBox = (p: Point, extra: string): HTMLElement => {
    const { col, row } = tileOf(p);
    const tile = el('span', { class: `tile ${extra}`, 'aria-hidden': 'true' });
    tile.style.left = `${(col / columns) * 100}%`;
    tile.style.top = `${(row / rows) * 100}%`;
    tile.style.width = `${100 / columns}%`;
    tile.style.height = `${100 / rows}%`;
    return tile;
  };

  function render(): void {
    for (const old of stage.querySelectorAll('.tile, .mark, .cursor, .ghost')) old.remove();
    stage.classList.toggle('dragging', ghost !== undefined);
    if (tiled) {
      for (const p of points) stage.append(tileBox(p, ''));
      if (focused) stage.append(tileBox(cursor, 'cursor-tile'));
    }
    if (ghost !== undefined) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'ghost');
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('aria-hidden', 'true');
      const svgEl = (tag: string, attributes: Record<string, number>): SVGElement => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [name, value] of Object.entries(attributes)) {
          node.setAttribute(name, String(value));
        }
        return node;
      };
      svg.append(
        svgEl('line', { x1: ghost.from.x, y1: ghost.from.y, x2: ghost.to.x, y2: ghost.to.y }),
        svgEl('circle', { cx: ghost.to.x, cy: ghost.to.y, r: 9 }),
      );
      stage.append(svg);
    }
    points.forEach((p, index) => {
      const mark = el('span', { class: 'mark', 'aria-hidden': 'true' }, String(index + 1));
      mark.style.left = pct(p.x, width);
      mark.style.top = pct(p.y, height);
      stage.append(mark);
    });
    if (focused && !tiled) {
      const marker = el('span', { class: 'cursor', 'aria-hidden': 'true' });
      marker.style.left = pct(cursor.x, width);
      marker.style.top = pct(cursor.y, height);
      stage.append(marker);
    }
    progress.textContent = `${format(m.link.progress, { done: points.length, count: 2 })} · ${points.length === 0 ? m.link.first : m.link.second}`;
    resetButton.disabled = disabled || points.length === 0;
  }
  render();

  const publish = (): void => {
    const [from, to] = points;
    ctx.onChange(
      from !== undefined && to !== undefined
        ? {
            type,
            taps: [{ ...from }, { ...to }],
            input: mode ?? 'keyboard',
            trace: recorder.snapshot(),
          }
        : undefined,
    );
  };
  /** Switching between pointer and keys starts over (never a mixed trace). */
  const useMode = (next: 'pointer' | 'keyboard'): void => {
    if (mode !== undefined && mode !== next) {
      recorder.reset();
      points = [];
      publish();
    }
    mode = next;
  };
  const reset = (): void => {
    gesture = undefined;
    ghost = undefined;
    recorder.reset();
    points = [];
    publish();
    render();
  };
  const point = (event: PointerEvent): Point => toImage(event, stage, width, height);

  stage.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (disabled || !isPrimaryPress(event)) return;
    stage.setPointerCapture?.(event.pointerId);
    useMode('pointer');
    const p = point(event);
    gesture = {
      pointerId: event.pointerId,
      samples: [{ x: round1(p.x), y: round1(p.y), now: event.timeStamp }],
    };
    ghost = undefined;
    render();
  });
  stage.addEventListener('pointermove', (event) => {
    if (gesture === undefined || event.pointerId !== gesture.pointerId) return;
    const p = point(event);
    gesture.samples.push({ x: round1(p.x), y: round1(p.y), now: event.timeStamp });
    const first = gesture.samples[0] as Point;
    if (Math.hypot(p.x - first.x, p.y - first.y) >= TAP_SLOP) {
      ghost = { from: first, to: p };
      render();
    }
  });
  stage.addEventListener('pointerup', (event) => {
    if (gesture === undefined || event.pointerId !== gesture.pointerId) return;
    const p = point(event);
    const samples = gesture.samples;
    samples.push({ x: round1(p.x), y: round1(p.y), now: event.timeStamp });
    gesture = undefined;
    ghost = undefined;
    const first = samples[0] as Point & { now: number };
    const last = samples[samples.length - 1] as Point & { now: number };
    if (Math.hypot(last.x - first.x, last.y - first.y) >= TAP_SLOP) {
      // One drag: from where it was pressed to where it was released.
      recorder.reset();
      for (const s of samples) recorder.add(s.x, s.y, s.now);
      points = [
        { x: first.x, y: first.y },
        { x: last.x, y: last.y },
      ];
    } else if (points.length === 1) {
      // The second tap; its trace is just the two taps.
      recorder.add(last.x, last.y, last.now);
      points = [...points, { x: last.x, y: last.y }];
    } else {
      recorder.reset();
      recorder.add(last.x, last.y, last.now);
      points = [{ x: last.x, y: last.y }];
    }
    render();
    publish();
  });
  stage.addEventListener('pointercancel', (event) => {
    if (gesture?.pointerId === event.pointerId) {
      gesture = undefined;
      ghost = undefined;
      render();
    }
  });
  stage.addEventListener('focus', () => ((focused = true), render()));
  stage.addEventListener('blur', () => ((focused = false), render()));
  stage.addEventListener('keydown', (event) => {
    if (disabled) return;
    const big = event.shiftKey;
    const stepX = tiled ? width / columns : big ? KEY_STEP_BIG : KEY_STEP;
    const stepY = tiled ? height / rows : big ? KEY_STEP_BIG : KEY_STEP;
    let dx = 0;
    let dy = 0;
    if (event.key === 'ArrowRight') dx = stepX;
    else if (event.key === 'ArrowLeft') dx = -stepX;
    else if (event.key === 'ArrowDown') dy = stepY;
    else if (event.key === 'ArrowUp') dy = -stepY;
    const selecting = event.key === 'Enter' || event.key === ' ';
    const undoing = event.key === 'Backspace';
    if (dx === 0 && dy === 0 && !selecting && !undoing) return;
    event.preventDefault();
    useMode('keyboard');
    // Strictly increasing key times: the server refuses equal timestamps from keys.
    const now = Math.max(event.timeStamp, lastKeyNow + 1);
    lastKeyNow = now;
    if (undoing) {
      if (points.length > 0) {
        points = points.slice(0, -1);
        render();
        publish();
      }
      return;
    }
    if (dx !== 0 || dy !== 0) {
      cursor = {
        x: Math.min(width, Math.max(0, cursor.x + dx)),
        y: Math.min(height, Math.max(0, cursor.y + dy)),
      };
      // Moving after both points are chosen starts the second choice again.
      if (points.length === 2) {
        points = points.slice(0, 1);
        publish();
      }
    }
    recorder.add(cursor.x, cursor.y, now);
    if (selecting) {
      points = [
        ...(points.length === 2 ? [] : points),
        { x: round1(cursor.x), y: round1(cursor.y) },
      ];
      publish();
    }
    render();
  });
  resetButton.addEventListener('click', reset);

  return {
    element,
    setDisabled(next) {
      disabled = next;
      if (next) {
        gesture = undefined;
        ghost = undefined;
      }
      render();
    },
    destroy() {
      gesture = undefined;
      ghost = undefined;
      recorder.reset();
    },
  };
}
