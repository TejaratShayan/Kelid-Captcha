/**
 * Styles of the element (Shadow DOM). Everything is themed through CSS custom properties that
 * inherit into the shadow root, so a page can restyle it from outside:
 *
 *   kelid-captcha { --kelid-accent: #0a7; --kelid-radius: 4px; }
 */
export const STYLES = `
:host {
  --kelid-bg: #ffffff;
  --kelid-surface: #f4f5f7;
  --kelid-fg: #1b1f2a;
  --kelid-muted: #5b6372;
  --kelid-border: #d5d9e0;
  --kelid-accent: #2457d6;
  --kelid-accent-fg: #ffffff;
  --kelid-ok: #11803f;
  --kelid-warn-bg: #fff4d6;
  --kelid-warn-fg: #6b4a00;
  --kelid-error: #b3261e;
  --kelid-radius: 12px;
  --kelid-font: system-ui, -apple-system, 'Segoe UI', Roboto, Vazirmatn, Tahoma, sans-serif;
  --kelid-max-width: 380px;
  display: block;
  max-width: var(--kelid-max-width);
  color-scheme: light;
}
:host([theme='dark']) {
  --kelid-bg: #161a22;
  --kelid-surface: #232834;
  --kelid-fg: #eceff5;
  --kelid-muted: #a3acbd;
  --kelid-border: #3a4150;
  --kelid-accent: #7aa2ff;
  --kelid-accent-fg: #0b1020;
  --kelid-ok: #5fd18a;
  --kelid-warn-bg: #3a3118;
  --kelid-warn-fg: #f3d98a;
  --kelid-error: #ff8f87;
  color-scheme: dark;
}
@media (prefers-color-scheme: dark) {
  :host([theme='auto']) {
    --kelid-bg: #161a22;
    --kelid-surface: #232834;
    --kelid-fg: #eceff5;
    --kelid-muted: #a3acbd;
    --kelid-border: #3a4150;
    --kelid-accent: #7aa2ff;
    --kelid-accent-fg: #0b1020;
    --kelid-ok: #5fd18a;
    --kelid-warn-bg: #3a3118;
    --kelid-warn-fg: #f3d98a;
    --kelid-error: #ff8f87;
    color-scheme: dark;
  }
}
:host([hidden]) { display: none; }
* { box-sizing: border-box; }
.root {
  font: 14px/1.5 var(--kelid-font);
  color: var(--kelid-fg);
  background: var(--kelid-bg);
  border: 1px solid var(--kelid-border);
  border-radius: var(--kelid-radius);
  padding: 14px;
  display: grid;
  gap: 10px;
}
.title { margin: 0; font-size: 15px; font-weight: 600; }
/* The instruction is the one thing the user must read first: a highlighted panel, full ink, bold. */
.text {
  margin: 0; padding: 12px 14px; border-radius: calc(var(--kelid-radius) - 4px);
  border-inline-start: 4px solid var(--kelid-accent); background: color-mix(in srgb, var(--kelid-accent) 12%, var(--kelid-bg));
  color: var(--kelid-fg); font-weight: 700; line-height: 1.7;
}
.note { margin: 0; padding: 8px 10px; border-radius: calc(var(--kelid-radius) - 4px); background: var(--kelid-warn-bg); color: var(--kelid-warn-fg); }
.error { color: var(--kelid-error); margin: 0; }
.status { margin: 0; color: var(--kelid-muted); }
.ok { color: var(--kelid-ok); font-weight: 600; margin: 0; }
.help { font-size: 12px; color: var(--kelid-muted); margin: 0; }
.footer { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
.btn {
  min-height: 40px; padding: 0 14px; border-radius: calc(var(--kelid-radius) - 2px);
  border: 1px solid var(--kelid-border); background: var(--kelid-surface); color: var(--kelid-fg);
  font: inherit; cursor: pointer;
}
.btn.primary { background: var(--kelid-accent); border-color: var(--kelid-accent); color: var(--kelid-accent-fg); }
.btn:disabled { opacity: 0.5; cursor: default; }
.btn:focus-visible, .piece:focus-visible, .disc:focus-visible, .stage:focus-visible {
  outline: 3px solid var(--kelid-accent); outline-offset: 2px;
}
/* Only the picture (pointer geometry) is physical left to right; texts and rows follow the locale. */
.puzzle { display: grid; gap: 10px; justify-items: center; }
.puzzle .stage, .puzzle .disc { direction: ltr; }
.puzzle .stage { position: relative; width: 100%; max-width: 360px; line-height: 0; touch-action: manipulation; cursor: crosshair; border-radius: var(--kelid-radius); user-select: none; -webkit-user-select: none; }
.puzzle .stage.dragging { touch-action: none; }
.puzzle .stage > img { width: 100%; border-radius: var(--kelid-radius); border: 1px solid var(--kelid-border); user-select: none; -webkit-user-drag: none; }
.slider .stage { overflow: hidden; border: 1px solid var(--kelid-border); background: var(--kelid-surface); touch-action: none; cursor: default; }
.slider .stage > img.picture { position: absolute; inset-block-start: 0; inset-inline-start: 0; width: 100%; border: 0; border-radius: 0; }
.slider .tray { position: absolute; inset-inline: 0; inset-block-end: 0; border-top: 1px dashed var(--kelid-border); }
.piece { position: absolute; cursor: grab; touch-action: none; user-select: none; border-radius: 8px; }
.piece:active { cursor: grabbing; }
.piece img { width: 100%; height: 100%; pointer-events: none; user-select: none; -webkit-user-drag: none; }
.disc { width: min(100%, 240px); aspect-ratio: 1; border-radius: 50%; overflow: hidden; border: 3px solid var(--kelid-bg); box-shadow: 0 0 0 1px var(--kelid-border); touch-action: none; cursor: grab; user-select: none; }
.disc img { display: block; width: 100%; height: 100%; -webkit-user-drag: none; }
.ring-stage { position: relative; width: min(100%, 240px); aspect-ratio: 1; border-radius: 50%; overflow: hidden; border: 3px solid var(--kelid-bg); box-shadow: 0 0 0 1px var(--kelid-border); direction: ltr; user-select: none; }
.ring-stage > img { display: block; width: 100%; height: 100%; -webkit-user-drag: none; pointer-events: none; }
.ring-inner { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); border-radius: 50%; cursor: grab; touch-action: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--kelid-bg) 80%, transparent); }
.ring-inner:active { cursor: grabbing; }
.ring-inner:focus-visible { outline: 3px solid var(--kelid-accent); outline-offset: 2px; }
.ring-inner-img { display: block; width: 100%; height: 100%; pointer-events: none; -webkit-user-drag: none; }
.scale-stage { overflow: hidden; cursor: default; }
.scale-piece { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%) scale(1); pointer-events: none; -webkit-user-drag: none; }
.scale-controls { width: 100%; max-width: 360px; }
.scale-range { flex: 1; accent-color: var(--kelid-accent); min-height: 36px; cursor: pointer; }
.buttons, .row { display: flex; align-items: center; gap: 10px; }
.row { direction: inherit; }
.progress { font-size: 13px; color: var(--kelid-muted); }
.hint { margin: 0; font-size: 12px; color: var(--kelid-muted); text-align: center; direction: inherit; }
.mark { position: absolute; width: 24px; height: 24px; margin: -12px 0 0 -12px; border-radius: 50%; background: var(--kelid-fg); color: var(--kelid-bg); font: 700 13px/24px var(--kelid-font); text-align: center; pointer-events: none; box-shadow: 0 0 0 2px var(--kelid-bg); }
.cursor { position: absolute; width: 28px; height: 28px; margin: -14px 0 0 -14px; border-radius: 50%; border: 3px dashed var(--kelid-fg); background: color-mix(in srgb, var(--kelid-bg) 40%, transparent); pointer-events: none; }
.tile { position: absolute; border: 3px solid var(--kelid-fg); box-shadow: inset 0 0 0 2px var(--kelid-bg); pointer-events: none; }
.cursor-tile { border-style: dashed; }
.ghost { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.ghost line { stroke: var(--kelid-fg); stroke-width: 3; stroke-dasharray: 6 4; vector-effect: non-scaling-stroke; }
.ghost circle { fill: none; stroke: var(--kelid-fg); stroke-width: 3; vector-effect: non-scaling-stroke; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.accessible { justify-items: stretch; }
.accessible-prompt { margin: 0; padding: 12px 14px; border-radius: calc(var(--kelid-radius) - 4px); background: var(--kelid-surface); border: 1px solid var(--kelid-border); font-weight: 600; }
.accessible-input { width: 100%; min-height: 40px; padding: 8px 12px; border-radius: calc(var(--kelid-radius) - 2px); border: 1px solid var(--kelid-border); background: var(--kelid-bg); color: var(--kelid-fg); font: inherit; }
.accessible-input:focus-visible { outline: 3px solid var(--kelid-accent); outline-offset: 2px; }
.checkbox { direction: inherit; }
.cb {
  display: flex; align-items: center; gap: 12px; min-height: 64px; padding: 10px 14px;
  border: 1px solid var(--kelid-border); border-radius: calc(var(--kelid-radius) - 2px);
  background: var(--kelid-surface); color: var(--kelid-fg); cursor: pointer; user-select: none; -webkit-user-select: none;
  touch-action: manipulation; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}
.cb:hover:not([aria-disabled='true']) { border-color: var(--kelid-accent); }
.cb[aria-disabled='true'] { cursor: default; }
.cb:focus-visible { outline: 3px solid var(--kelid-accent); outline-offset: 2px; }
.cb-mark {
  flex: none; width: 28px; height: 28px; display: grid; place-items: center; box-sizing: border-box;
  border: 2px solid var(--kelid-muted); border-radius: 6px; background: var(--kelid-bg);
  color: var(--kelid-accent-fg); position: relative;
}
.cb:hover:not([aria-disabled='true']) .cb-mark { border-color: var(--kelid-accent); }
.cb[data-confirmed] .cb-mark {
  border-radius: 50%; background: var(--kelid-ok); border-color: var(--kelid-ok); color: #ffffff;
}
.cb[data-confirmed] .cb-status { color: var(--kelid-ok); font-weight: 600; }
.cb-check-svg { width: 17px; height: 17px; display: block; }
.cb-check-svg path { stroke-dasharray: 26; stroke-dashoffset: 0; }
/* While PoW runs or waiting for server confirmation, show a crisp circular loading spinner. */
.cb[aria-busy='true'] .cb-mark,
.cb[data-pending] .cb-mark {
  border-radius: 50%;
  border: 3px solid color-mix(in srgb, var(--kelid-accent) 22%, transparent);
  border-top-color: var(--kelid-accent);
  background: transparent;
}
.cb-body { flex: 1; min-width: 0; display: grid; gap: 2px; }
.cb-label { font-weight: 600; line-height: 1.3; }
/* Proof-of-work progress: a ring that fills around the box, and the percentage beside it. */
.cb[data-working] .cb-mark::before {
  content: ''; position: absolute; inset: -6px; border-radius: 10px;
  background: conic-gradient(var(--kelid-accent) calc(var(--kelid-progress, 0) * 1turn), color-mix(in srgb, var(--kelid-accent) 16%, transparent) 0);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
  padding: 3px; box-sizing: border-box;
}
.cb-pct { font-size: 12px; font-variant-numeric: tabular-nums; color: var(--kelid-accent); min-width: 4ch; text-align: end; }
.cb-pct:empty { display: none; }
.cb-status { font-size: 12px; color: var(--kelid-muted); line-height: 1.25; }
.cb-status:empty { display: none; }
.cb-brand {
  flex: none; display: grid; justify-items: center; gap: 1px; padding-inline-start: 8px;
  border-inline-start: 1px solid color-mix(in srgb, var(--kelid-border) 70%, transparent);
  color: var(--kelid-muted); line-height: 1.1;
}
.cb-brand-icon { width: 18px; height: 18px; color: var(--kelid-accent); }
.cb-brand-name { font-size: 11px; font-weight: 700; color: var(--kelid-fg); letter-spacing: 0.01em; }
.cb-brand-sub { font-size: 9px; opacity: 0.8; }
@media (prefers-reduced-motion: no-preference) {
  .btn { transition: background 0.12s; }
  .cb { transition: border-color 0.15s, background 0.15s, box-shadow 0.15s; }
  .cb-mark { transition: border-color 0.15s, background 0.15s, border-radius 0.18s; }
  .cb[aria-busy='true'] .cb-mark,
  .cb[data-pending] .cb-mark { animation: kelid-spin 0.75s linear infinite; }
  .cb[data-confirmed] .cb-mark { animation: kelid-pop 0.24s ease-out; }
  .cb[data-confirmed] .cb-check-svg path { animation: kelid-draw 0.26s ease-out forwards; }
}
@keyframes kelid-spin { to { transform: rotate(360deg); } }
@keyframes kelid-pop { 0% { transform: scale(0.72); } 70% { transform: scale(1.08); } 100% { transform: scale(1); } }
@keyframes kelid-draw { from { stroke-dashoffset: 26; } to { stroke-dashoffset: 0; } }
`;
