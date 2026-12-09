import type { Messages } from '../i18n.js';
import type { PuzzleAnswer, PuzzleChallenge } from '../types.js';

/** What a puzzle view needs from the element that hosts it. */
export interface PuzzleContext {
  readonly challenge: PuzzleChallenge;
  readonly messages: Messages;
  /** Called whenever the answer becomes complete (`undefined` when it is incomplete again). */
  readonly onChange: (answer: PuzzleAnswer | undefined) => void;
  /** Enter on a complete answer. */
  readonly onConfirm: () => void;
}

export interface PuzzleView {
  readonly element: HTMLElement;
  /** Busy (loading, solving): the puzzle ignores input and drops any gesture in progress. */
  setDisabled(disabled: boolean): void;
  /** Checkbox only: the answer was sent (`solved`) and, once `confirmed`, accepted by the server. */
  setSolved?(solved: boolean, confirmed: boolean): void;
  /** Checkbox only: how far the proof of work got (0..1). */
  setProgress?(fraction: number): void;
  /** Releases listeners and drops state; nothing may outlive the puzzle. */
  destroy(): void;
}

type Child = Node | string | false | null | undefined;

/** Tiny element builder. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number | boolean | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === false || child === null || child === undefined) continue;
    node.append(child);
  }
  return node;
}

/** A press that starts a gesture: the primary mouse button, or any touch/pen contact. */
export const isPrimaryPress = (event: PointerEvent): boolean =>
  event.pointerType !== 'mouse' || event.button === 0;

export const pct = (value: number, of: number): string => `${(value / of) * 100}%`;
export const round1 = (value: number): number => Math.round(value * 10) / 10;

/** Pointer position in the picture's own pixels, whatever size it is displayed at. */
export function toImage(
  event: { clientX: number; clientY: number },
  box: HTMLElement,
  width: number,
  height: number,
): { x: number; y: number } {
  const rect = box.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / (rect.width || 1)) * width,
    y: ((event.clientY - rect.top) / (rect.height || 1)) * height,
  };
}

export function picture(challenge: PuzzleChallenge, alt: string): HTMLImageElement {
  const image = el('img', { src: challenge.image, alt, draggable: 'false' });
  image.draggable = false;
  return image;
}
