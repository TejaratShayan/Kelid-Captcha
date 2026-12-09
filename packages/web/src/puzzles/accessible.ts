import type { Messages } from '../i18n.js';
import type { AccessibleAnswer, AccessibleChallenge } from '../types.js';
import { el, type PuzzleView } from './common.js';

export interface AccessibleContext {
  readonly challenge: AccessibleChallenge;
  readonly messages: Messages;
  readonly onChange: (answer: AccessibleAnswer | undefined) => void;
  readonly onConfirm: () => void;
}

/**
 * Non-visual text/spoken challenge view for screen-reader and low-vision users.
 * Shows the server prompt inside an ARIA-labelled region, offers an optional Web Speech API
 * "Listen" button when `speechSynthesis` is available, and submits the typed answer on Enter.
 */
export function createAccessiblePuzzle({
  challenge,
  messages,
  onChange,
  onConfirm,
}: AccessibleContext): PuzzleView {
  const promptId = `kelid-acc-${challenge.id.slice(0, 8)}`;
  const promptEl = el('p', {
    id: promptId,
    class: 'accessible-prompt',
    role: 'status',
    'aria-live': 'polite',
    'data-testid': 'accessible-prompt',
  });
  promptEl.textContent = challenge.prompt;
  // The server writes the prompt in English: keep it left to right inside RTL widgets, and let
  // assistive technology read it with an English voice.
  promptEl.setAttribute('lang', 'en');
  promptEl.setAttribute('dir', 'ltr');

  const input = el('input', {
    type: 'text',
    class: 'accessible-input',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: messages.accessible.placeholder,
    'aria-labelledby': promptId,
    'data-testid': 'accessible-input',
  });

  const controls: HTMLElement[] = [];
  let listenBtn: HTMLButtonElement | undefined;
  const speech =
    typeof globalThis !== 'undefined' &&
    'speechSynthesis' in globalThis &&
    typeof SpeechSynthesisUtterance !== 'undefined'
      ? globalThis.speechSynthesis
      : undefined;

  if (speech !== undefined) {
    listenBtn = el('button', {
      type: 'button',
      class: 'btn',
      'data-testid': 'accessible-listen',
    });
    listenBtn.textContent = `🔊 ${messages.accessible.listen}`;
    listenBtn.addEventListener('click', () => {
      try {
        speech.cancel();
        const utterance = new SpeechSynthesisUtterance(challenge.prompt);
        // The prompt is English (see the server): an English voice reads it on every system.
        utterance.lang = 'en-US';
        speech.speak(utterance);
      } catch {
        // Speech synthesis is optional; ignore browser restrictions.
      }
    });
    controls.push(listenBtn);
  }

  const sync = (): void => {
    const value = input.value.trim();
    onChange(value === '' ? undefined : { text: value, input: 'keyboard' });
  };
  input.addEventListener('input', sync);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && input.value.trim() !== '') {
      event.preventDefault();
      onConfirm();
    }
  });

  const root = el(
    'div',
    { class: 'puzzle accessible', 'data-testid': 'puzzle-accessible' },
    promptEl,
    input,
    ...(controls.length > 0 ? [el('div', { class: 'row' }, ...controls)] : []),
  );

  return {
    element: root,
    setDisabled(disabled: boolean) {
      input.disabled = disabled;
      if (listenBtn !== undefined) listenBtn.disabled = disabled;
    },
    destroy() {
      try {
        speech?.cancel();
      } catch {
        // Ignore cleanup errors.
      }
    },
  };
}
