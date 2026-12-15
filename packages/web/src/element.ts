import {
  createKelidClient,
  EXPIRY_MARGIN_MS,
  isAccessible,
  isCheckbox,
  isPuzzle,
  type KelidClient,
  KelidRequestError,
  msLeft,
} from './client.js';
import {
  detectLocale,
  format,
  localeDirection,
  type Locale,
  type MessageOverrides,
  type Messages,
  resolveMessages,
} from './i18n.js';
import { solvePow } from './pow.js';
import { el, type PuzzleContext, type PuzzleView } from './puzzles/common.js';
import { createAccessiblePuzzle } from './puzzles/accessible.js';
import { createCheckbox } from './puzzles/checkbox.js';
import { createIconsPuzzle } from './puzzles/icons.js';
import { createLinkPuzzle } from './puzzles/link.js';
import { createRingPuzzle } from './puzzles/ring.js';
import { createRotatePuzzle } from './puzzles/rotate.js';
import { createScalePuzzle } from './puzzles/scale.js';
import { createSliderPuzzle } from './puzzles/slider.js';
import { collectSignals } from './signals.js';
import { STYLES } from './styles.js';
import type {
  AccessibleAnswer,
  CheckboxAnswer,
  ClientSignals,
  KelidChallenge,
  KelidSolution,
  KelidType,
  PuzzleAnswer,
} from './types.js';

export interface KelidErrorDetail {
  /** `network`: could not reach the endpoint; `rate-limited`: 429; `server`: other failures; `pow`: proof of work failed. */
  readonly code: 'network' | 'rate-limited' | 'server' | 'pow';
  readonly message: string;
  readonly status?: number;
  readonly retryAfterSeconds?: number;
}

/** Why the host asks for a new puzzle: shows the matching note. */
export type ResetReason = 'invalid' | 'expired';

/** The note shown above a puzzle: a reset reason, or `puzzle` after a checkbox escalated to one. */
type Notice = ResetReason | 'puzzle';

const PUZZLE_VIEWS: Record<KelidType, (context: PuzzleContext) => PuzzleView> = {
  slider: createSliderPuzzle,
  rotate: createRotatePuzzle,
  ring: createRingPuzzle,
  scale: createScalePuzzle,
  icons: createIconsPuzzle,
  odd: createIconsPuzzle,
  swap: createLinkPuzzle,
  pair: createLinkPuzzle,
  shadow: createLinkPuzzle,
  gobang: createLinkPuzzle,
  keypath: createLinkPuzzle,
};

let sharedSheet: CSSStyleSheet | null | undefined;

/**
 * Applies the styles without an inline `<style>` element where the browser can: a constructable
 * stylesheet is not blocked by a strict `style-src` CSP, a `<style>` text node is (unless the page
 * allows `'unsafe-inline'`), so that is only the fallback.
 */
function applyStyles(root: ShadowRoot): void {
  try {
    if (sharedSheet === undefined) {
      sharedSheet =
        typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in root
          ? new CSSStyleSheet()
          : null;
      sharedSheet?.replaceSync(STYLES);
    }
    if (sharedSheet !== null) {
      root.adoptedStyleSheets = [sharedSheet];
      return;
    }
  } catch {
    sharedSheet = null;
  }
  const style = document.createElement('style');
  style.textContent = STYLES;
  root.append(style);
}

type State = 'idle' | 'loading' | 'ready' | 'solving' | 'solved' | 'error';

/**
 * `<kelid-captcha>`: the puzzle widget.
 *
 *     <kelid-captcha endpoint="/kelid/challenge" action="login"></kelid-captcha>
 *     el.addEventListener('kelid-solved', (event) => send(event.detail));
 *
 * Attributes: `endpoint`, `action`, `locale` (fa | en), `theme` (light | dark | auto), `level`
 * (captcha | checkbox | pow), `field` (name of a hidden input that mirrors the solution as JSON), `manual`
 * (do not load on connect). Events (all bubble and cross shadow boundaries): `kelid-solved`
 * (detail: the solution object to send to your server), `kelid-error`, `kelid-expired`.
 * API: `reset(reason?)`, `escalate()`, `refresh()`, `solution`, `signals`, `messages`, `fetch`.
 *
 * Level `checkbox` shows an "I'm not a robot" box instead of a puzzle. When your server answers
 * `challenge_required` with `level: 'captcha'` (a doubtful checkbox), call `escalate()`: the same
 * element then shows a puzzle.
 *
 * Concurrency and lifecycle: every request carries a sequence number and an AbortController, so
 * a late response never replaces a newer puzzle; leaving the page (disconnect) cancels the
 * request, the proof-of-work workers and the timers.
 */
export class KelidCaptchaElement extends HTMLElement {
  static readonly observedAttributes = [
    'endpoint',
    'action',
    'locale',
    'theme',
    'level',
    'field',
    'accessible',
  ];

  readonly #root: ShadowRoot;
  #client: KelidClient | undefined;
  #messageOverrides: MessageOverrides = {};
  #fetch: typeof fetch | undefined;

  #state: State = 'idle';
  #challenge: (KelidChallenge & { deadline: number }) | undefined;
  #answer: PuzzleAnswer | AccessibleAnswer | CheckboxAnswer | undefined;
  #accessibleMode = false;
  /** Set by `escalate()`: ask for a puzzle whatever the `level` attribute says. */
  #escalated = false;
  #solution: KelidSolution | undefined;
  #view: PuzzleView | undefined;
  #notice: Notice | undefined;
  /** Set by `confirm()`: the server accepted the current solution (only then "Verified" is shown). */
  #confirmed = false;
  /** How far the current proof of work got (0..1), for the checkbox's progress ring. */
  #powProgress = 0;
  #errorText: string | undefined;
  #pow: Promise<number> | undefined;
  #powController: AbortController | undefined;
  #loadController: AbortController | undefined;
  #solveController: AbortController | undefined;
  #sequence = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #startedAt = Date.now();
  #attempt = 1;
  #untrustedEvent = false;
  #field: HTMLInputElement | undefined;

  // Static parts of the shadow tree.
  readonly #title = el('p', { class: 'title', part: 'title' });
  readonly #text = el('p', { class: 'text', part: 'text', 'data-testid': 'kelid-instruction' });
  readonly #noteBox = el('p', {
    class: 'note',
    part: 'note',
    role: 'status',
    hidden: true,
    'data-testid': 'kelid-note',
  });
  readonly #errorBox = el('p', {
    class: 'error',
    part: 'error',
    role: 'alert',
    hidden: true,
    'data-testid': 'kelid-error',
  });
  readonly #puzzleBox = el('div', { class: 'puzzle-box', part: 'puzzle' });
  readonly #status = el('p', {
    class: 'status',
    role: 'status',
    hidden: true,
    'data-testid': 'kelid-status',
  });
  readonly #verified = el('p', {
    class: 'ok',
    role: 'status',
    hidden: true,
    'data-testid': 'kelid-verified',
  });
  readonly #helpText = el('p', { class: 'help', hidden: true });
  readonly #accessibleToggle = el('button', {
    type: 'button',
    class: 'btn',
    part: 'button',
    hidden: true,
    'data-testid': 'kelid-accessible-toggle',
  });
  readonly #refresh = el('button', {
    type: 'button',
    class: 'btn',
    part: 'button',
    'data-testid': 'kelid-refresh',
  });
  readonly #confirm = el('button', {
    type: 'button',
    class: 'btn primary',
    part: 'button primary',
    'data-testid': 'kelid-confirm',
  });
  readonly #container = el('div', { class: 'root', part: 'root' });

  constructor() {
    super();
    this.#root = this.attachShadow({ mode: 'open' });
    applyStyles(this.#root);
    this.#container.append(
      this.#title,
      this.#text,
      this.#noteBox,
      this.#errorBox,
      this.#puzzleBox,
      this.#status,
      this.#verified,
      this.#helpText,
      el('div', { class: 'footer' }, this.#accessibleToggle, this.#refresh, this.#confirm),
    );
    this.#root.append(this.#container);
    this.#accessibleToggle.addEventListener('click', () => void this.#toggleAccessible());
    this.#refresh.addEventListener('click', () => void this.refresh());
    this.#confirm.addEventListener('click', () => void this.#submit());
    const checkTrust = (event: Event): void => {
      if (event.isTrusted === false) this.#untrustedEvent = true;
    };
    // Script-made events (`dispatchEvent`, `element.click()`) are never trusted; a real gesture is.
    for (const type of ['pointerdown', 'pointerup', 'keydown', 'click', 'input']) {
      this.#container.addEventListener(type, checkTrust, { capture: true });
    }
  }

  // ---- public API -------------------------------------------------------------------------

  /** The solution to send to your server, once the user solved the puzzle (cleared on expiry and reset). */
  get solution(): KelidSolution | undefined {
    return this.#solution;
  }

  /** Hints for the server's risk scoring; send them with the solution as `kelidSignals`. */
  get signals(): ClientSignals {
    return collectSignals(this.#startedAt, { untrusted: this.#untrustedEvent });
  }

  /** The challenge on screen (without the answer: the server never sends it). */
  get challenge(): KelidChallenge | undefined {
    return this.#challenge;
  }

  /** Overrides of the built-in texts, e.g. `{ title: 'Are you human?', rotate: { left: 'Left' } }`. */
  get messages(): Messages {
    return resolveMessages(this.#locale, this.#messageOverrides);
  }
  set messages(overrides: MessageOverrides) {
    this.#messageOverrides = overrides;
    this.#render();
    this.#remountView();
  }

  /** Custom `fetch` for the challenge request (tests, auth headers). */
  set fetch(value: typeof fetch | undefined) {
    this.#fetch = value;
    this.#client = undefined;
  }

  /**
   * Starts over with a fresh puzzle. Call it after your server refused a solution: pass the
   * `reason` from the response (`invalid` shows "that was not right", `expired` shows "timed out").
   */
  reset(reason?: ResetReason): Promise<void> {
    if (!this.isConnected) return Promise.resolve();
    this.#solution = undefined;
    if (reason === undefined && this.#escalated) {
      this.#escalated = false;
      this.#client = undefined;
    }
    this.#attempt = reason === undefined ? 1 : this.#attempt + 1;
    return this.#load({ notice: reason });
  }

  async #toggleAccessible(): Promise<void> {
    if (this.#state === 'loading' || this.#state === 'solving') return;
    const previous = this.#accessibleMode;
    this.#accessibleMode = !previous;
    this.#solution = undefined;
    // If the other mode cannot be loaded (rate limit, disabled on the server), go back to the mode
    // the user came from, so Retry offers that puzzle again instead of failing the same way.
    await this.#load({ revertAccessibleTo: previous });
  }

  /**
   * The server judged a checkbox doubtful and asked for a puzzle (`challenge_required` with
   * `level: 'captcha'`): the same element loads a puzzle and says so. Ends when the `level`
   * attribute changes or on `reset()` without a reason.
   */
  escalate(): Promise<void> {
    if (!this.isConnected) return Promise.resolve();
    this.#escalated = true;
    this.#client = undefined;
    this.#solution = undefined;
    return this.#load({ notice: 'puzzle' });
  }

  /**
   * Your server accepted the solution: show "Verified". Until then the widget only says the answer
   * was sent, because the browser cannot know whether it was right (the answer lives on the
   * server). On a refusal call `reset(reason)` instead.
   */
  confirm(): void {
    if (this.#state !== 'solved') return;
    this.#confirmed = true;
    this.#render();
  }

  /** "Another puzzle": a puzzle of a different type. */
  refresh(): Promise<void> {
    if (this.#state === 'loading' || this.#state === 'solving') return Promise.resolve();
    this.#solution = undefined;
    return this.#load({ avoid: this.#challenge?.type });
  }

  /** Loads the first puzzle (for the `manual` attribute). */
  load(): Promise<void> {
    return this.#load({});
  }

  // ---- lifecycle --------------------------------------------------------------------------

  connectedCallback(): void {
    this.#startedAt = Date.now();
    this.#render();
    if (this.#state === 'idle' && !this.hasAttribute('manual')) void this.#load({});
  }

  disconnectedCallback(): void {
    // Work started by this element ends with it.
    this.#cancelAll();
    this.#view?.destroy();
    this.#view = undefined;
    this.#puzzleBox.replaceChildren();
    this.#challenge = undefined;
    this.#answer = undefined;
    this.#setSolution(undefined);
    this.#state = 'idle';
  }

  attributeChangedCallback(name: string, previous: string | null, next: string | null): void {
    if (previous === next) return;
    if (name === 'endpoint' || name === 'action' || name === 'level') {
      this.#client = undefined;
      this.#escalated = false;
      if (this.isConnected && this.#state !== 'idle') void this.#load({});
    } else if (name === 'field') {
      this.#syncField();
    } else if (name === 'locale') {
      this.#render();
      this.#remountView();
    } else {
      this.#render();
    }
  }

  // ---- internals --------------------------------------------------------------------------

  get #locale(): Locale {
    return detectLocale(
      this.getAttribute('locale'),
      this.closest('[lang]')?.getAttribute('lang') ?? document.documentElement.lang,
    );
  }

  /** The level asked of the server: the attribute, or a puzzle after an escalation. */
  get #requestedLevel(): 'pow' | 'checkbox' | 'captcha' {
    if (this.#escalated) return 'captcha';
    const level = this.getAttribute('level');
    return level === 'pow' || level === 'checkbox' ? level : 'captcha';
  }

  get #clientOrCreate(): KelidClient {
    this.#client ??= createKelidClient({
      endpoint: this.getAttribute('endpoint') ?? '/kelid/challenge',
      action: this.getAttribute('action') ?? 'default',
      level: this.#requestedLevel,
      ...(this.#fetch !== undefined && { fetch: this.#fetch }),
    });
    return this.#client;
  }

  #cancelAll(): void {
    this.#sequence += 1;
    this.#loadController?.abort();
    this.#powController?.abort();
    this.#solveController?.abort();
    this.#loadController = this.#powController = this.#solveController = undefined;
    this.#pow = undefined;
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  async #load(options: {
    avoid?: KelidType | undefined;
    notice?: Notice | undefined;
    revertAccessibleTo?: boolean | undefined;
  }): Promise<void> {
    this.#cancelAll();
    const sequence = this.#sequence;
    const controller = new AbortController();
    this.#loadController = controller;
    this.#notice = options.notice;
    this.#confirmed = false;
    this.#errorText = undefined;
    this.#untrustedEvent = false;
    this.#answer = undefined;
    this.#setSolution(undefined);
    this.#state = 'loading';
    this.#render();
    this.#view?.setDisabled(true);
    try {
      const challenge = await this.#clientOrCreate.challenge({
        ...(options.avoid !== undefined && !this.#accessibleMode && { avoid: options.avoid }),
        ...(this.#accessibleMode && { accessible: true }),
        signal: controller.signal,
      });
      // A newer request (or a disconnect) superseded this one: never let a late response win.
      if (sequence !== this.#sequence) return;
      this.#challenge = challenge;
      // A checkbox was asked for but the server (too many doubtful boxes) sent a puzzle: say why.
      if (this.#requestedLevel === 'checkbox' && challenge.level === 'captcha') {
        this.#notice = 'puzzle';
      }
      // `fillTimeMs` counts from the moment this puzzle appeared, not from page load.
      this.#startedAt = Date.now();
      this.#startPow(challenge);
      if (!isPuzzle(challenge) && !isAccessible(challenge) && !isCheckbox(challenge)) {
        // The invisible level: only proof of work, solved without any interaction.
        await this.#finish(sequence);
        return;
      }
      this.#state = 'ready';
      this.#mountView();
      this.#armTimer();
      this.#render();
    } catch (error) {
      if (sequence !== this.#sequence || controller.signal.aborted) return;
      if (options.revertAccessibleTo !== undefined)
        this.#accessibleMode = options.revertAccessibleTo;
      this.#fail(error);
    }
  }

  #startPow(challenge: KelidChallenge): void {
    this.#powController?.abort();
    this.#powController = new AbortController();
    const controller = this.#powController;
    // Solved while the user works on the puzzle. A failure surfaces when the answer is submitted.
    this.#powProgress = challenge.pow === undefined ? 1 : 0;
    // Shown by the checkbox (a ring and a percentage); ignored once this proof of work is stale.
    const onProgress = (fraction: number): void => {
      if (controller !== this.#powController) return;
      this.#powProgress = fraction;
      this.#view?.setProgress?.(fraction);
    };
    this.#pow =
      challenge.pow === undefined
        ? Promise.resolve(0)
        : solvePow(challenge.pow, controller.signal, onProgress);
    this.#pow.then(
      () => onProgress(1),
      () => undefined,
    );
  }

  #mountView(): void {
    this.#view?.destroy();
    this.#puzzleBox.replaceChildren();
    this.#view = undefined;
    const challenge = this.#challenge;
    if (challenge === undefined) return;
    if (isAccessible(challenge)) {
      const view = createAccessiblePuzzle({
        challenge,
        messages: this.messages,
        onChange: (answer) => {
          this.#answer = answer;
          this.#render();
        },
        onConfirm: () => void this.#submit(),
      });
      this.#view = view;
      this.#puzzleBox.append(view.element);
      return;
    }
    if (isCheckbox(challenge)) {
      const view = createCheckbox({
        messages: this.messages,
        locale: this.#locale,
        host: this,
        onActivate: (answer) => {
          this.#answer = answer;
          void this.#submit();
        },
      });
      this.#view = view;
      this.#puzzleBox.append(view.element);
      view.setProgress?.(this.#powProgress);
      return;
    }
    if (!isPuzzle(challenge)) return;
    const context = {
      challenge,
      messages: this.messages,
      onChange: (answer: PuzzleAnswer | undefined) => {
        this.#answer = answer;
        this.#render();
      },
      onConfirm: () => void this.#submit(),
    };
    const view = PUZZLE_VIEWS[challenge.type](context);
    this.#view = view;
    this.#puzzleBox.append(view.element);
  }

  /** Rebuilds the puzzle in another language without losing the challenge. */
  #remountView(): void {
    if (this.#challenge !== undefined && (this.#state === 'ready' || this.#state === 'solving')) {
      this.#answer = undefined;
      this.#mountView();
      this.#view?.setDisabled(this.#state === 'solving');
    }
  }

  /** A puzzle lives a couple of minutes on the server: shortly before that, fetch a fresh one. */
  #armTimer(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    const challenge = this.#challenge;
    if (challenge === undefined) return;
    const left = msLeft(challenge);
    if (!Number.isFinite(left)) return;
    this.#timer = setTimeout(() => this.#expire(), Math.max(0, left));
  }

  #expire(): void {
    this.#timer = undefined;
    if (this.#state === 'loading' || this.#state === 'solving') return;
    const wasSolved = this.#state === 'solved';
    this.#setSolution(undefined);
    if (wasSolved || this.#state === 'ready') {
      this.dispatchEvent(new CustomEvent('kelid-expired', { bubbles: true, composed: true }));
    }
    void this.#load({ notice: 'expired' });
  }

  async #submit(): Promise<void> {
    const challenge = this.#challenge;
    const answer = this.#answer;
    if (this.#state !== 'ready' || challenge === undefined || answer === undefined) return;
    // Too late to be accepted: replace the puzzle instead of sending a doomed answer.
    if (msLeft(challenge) <= 0) {
      this.#expire();
      return;
    }
    const sequence = this.#sequence;
    this.#state = 'solving';
    this.#view?.setDisabled(true);
    this.#render();
    await this.#finish(sequence);
  }

  /** Waits for the proof of work and publishes the solution. */
  async #finish(sequence: number): Promise<void> {
    const challenge = this.#challenge;
    if (challenge === undefined || this.#pow === undefined) return;
    try {
      const powNumber = await this.#pow;
      if (sequence !== this.#sequence) return;
      const solution: KelidSolution = { id: challenge.id, powNumber, ...this.#answer };
      this.#state = 'solved';
      this.#setSolution(solution);
      this.#render();
      this.dispatchEvent(
        new CustomEvent<KelidSolution>('kelid-solved', {
          detail: solution,
          bubbles: true,
          composed: true,
        }),
      );
    } catch (error) {
      if (sequence !== this.#sequence) return;
      this.#fail(
        new KelidRequestError(error instanceof Error ? error.message : 'Proof of work failed', -1),
      );
    }
  }

  #fail(error: unknown): void {
    this.#state = 'error';
    const request = error instanceof KelidRequestError ? error : undefined;
    const detail: KelidErrorDetail =
      request === undefined
        ? { code: 'server', message: error instanceof Error ? error.message : String(error) }
        : request.status === -1
          ? { code: 'pow', message: request.message }
          : request.status === 0
            ? { code: 'network', message: request.message }
            : request.status === 429
              ? {
                  code: 'rate-limited',
                  message: request.message,
                  status: 429,
                  ...(request.retryAfterSeconds !== undefined && {
                    retryAfterSeconds: request.retryAfterSeconds,
                  }),
                }
              : { code: 'server', message: request.message, status: request.status };
    const m = this.messages;
    this.#errorText =
      detail.code === 'rate-limited'
        ? format(m.tooMany, { seconds: detail.retryAfterSeconds ?? 30 })
        : m.error;
    this.#render();
    this.dispatchEvent(
      new CustomEvent<KelidErrorDetail>('kelid-error', { detail, bubbles: true, composed: true }),
    );
  }

  #setSolution(solution: KelidSolution | undefined): void {
    this.#solution = solution;
    this.#syncField();
  }

  /** Mirrors the solution into a hidden input of the light DOM, so plain forms work. */
  #syncField(): void {
    const name = this.getAttribute('field');
    if (name === null || name === '') {
      this.#field?.remove();
      this.#field = undefined;
      return;
    }
    if (this.#field === undefined) {
      this.#field = el('input', { type: 'hidden' });
      this.append(this.#field);
    }
    this.#field.name = name;
    this.#field.value =
      this.#solution === undefined
        ? ''
        : JSON.stringify({ ...this.#solution, signals: this.signals });
  }

  #render(): void {
    const m = this.messages;
    const locale = this.#locale;
    const theme = this.getAttribute('theme');
    if (theme === null) this.setAttribute('theme', 'auto');
    this.#container.setAttribute('dir', localeDirection(locale));
    this.#container.setAttribute('lang', locale);
    const busy = this.#state === 'loading' || this.#state === 'solving';
    this.#container.setAttribute('aria-busy', String(busy));
    this.#title.textContent = m.title;
    const type = this.#challenge?.type;
    const isAcc = this.#challenge?.accessible === true;
    // The checkbox is a single compact control: it brings its own label and status.
    const box = this.#challenge !== undefined && isCheckbox(this.#challenge);
    this.#title.hidden = box;
    this.#text.textContent =
      this.#state === 'solved'
        ? ''
        : isAcc
          ? m.accessible.text
          : type === undefined
            ? ''
            : m[type].text;
    this.#text.hidden = this.#text.textContent === '';

    const noteText =
      this.#notice === 'invalid'
        ? m.wrong
        : this.#notice === 'expired'
          ? m.expired
          : this.#notice === 'puzzle'
            ? m.checkbox.puzzle
            : '';
    this.#noteBox.textContent = noteText;
    this.#noteBox.hidden = noteText === '' || this.#state === 'solved';
    this.#errorBox.textContent = this.#errorText ?? '';
    this.#errorBox.hidden = this.#errorText === undefined;

    this.#status.textContent = box
      ? ''
      : this.#state === 'loading'
        ? m.loading
        : this.#state === 'solving'
          ? m.solving
          : '';
    this.#status.hidden = this.#status.textContent === '';
    this.#verified.textContent =
      this.#state === 'solved' && !box ? (this.#confirmed ? `✓ ${m.verified}` : m.sent) : '';
    this.#verified.hidden = this.#state !== 'solved' || box;
    this.#helpText.textContent = m.help;
    this.#helpText.hidden = this.#attempt <= 1 || this.#state === 'solved';
    this.#puzzleBox.hidden = (this.#state === 'solved' && !box) || this.#state === 'error';

    const hasPuzzle = this.#challenge !== undefined && this.#challenge.level === 'captcha';
    const showAccessibleToggle =
      this.hasAttribute('accessible') &&
      this.getAttribute('accessible') !== 'false' &&
      this.getAttribute('level') !== 'pow';
    this.#accessibleToggle.textContent = this.#accessibleMode
      ? m.accessible.visual
      : m.accessible.toggle;
    this.#accessibleToggle.disabled = busy;
    this.#accessibleToggle.hidden =
      !showAccessibleToggle || this.#state === 'solved' || this.#state === 'error' || !hasPuzzle;
    this.#refresh.textContent = this.#state === 'error' ? m.retry : m.refresh;
    this.#refresh.disabled = busy;
    this.#refresh.hidden = this.#state === 'solved' || (!hasPuzzle && this.#state !== 'error');
    this.#confirm.textContent = m.confirm;
    this.#confirm.disabled = this.#state !== 'ready' || this.#answer === undefined;
    this.#confirm.hidden = this.#state === 'solved' || this.#state === 'error' || !hasPuzzle;
    this.#view?.setDisabled(busy);
    this.#view?.setSolved?.(this.#state === 'solved', this.#confirmed);
  }
}

export { EXPIRY_MARGIN_MS };
