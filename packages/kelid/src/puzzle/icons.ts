import { encodeIndexedPng, snapToPalette } from './png.js';
import { hsl, Raster, type Point, type Rgb } from './raster.js';
import { drawLine, drawPolygons, paintBackground } from './scene.js';
import { type Icon, drawIcon, iconColor } from './glyph.js';
import { ICON_KINDS } from './shapes.js';
import { allowedGlyphs } from './style.js';
import type { PromptGlyph } from './prompt-glyphs.js';
import { layoutText, registerPromptGlyphs } from './text.js';
import type { Rng } from './rng.js';
import type { GeneratedPuzzle } from './types.js';

export const ICONS_WIDTH = 340;
export const ICONS_HEIGHT = 210;
/** Height of the prompt strip at the top; the tappable scene is below it. */
export const ICONS_STRIP = 46;
/** Accepted distance between a tap and the icon centre, in image pixels. */
export const ICONS_TOLERANCE = 17;
export interface PromptSpec {
  readonly text: string;
  readonly digits: readonly [string, string, string, string];
  readonly rtl?: boolean;
  /** Optional extra glyph outlines (Unicode code point -> glyph) needed by `text` / `digits`. */
  readonly glyphs?: Readonly<Record<number, PromptGlyph>>;
}

/** Built-in prompts rendered into the `icons` image. */
const PROMPTS: Record<'fa' | 'en', PromptSpec> = {
  fa: { text: 'به ترتیب لمس کنید', digits: ['۱', '۲', '۳', '۴'], rtl: true },
  en: { text: 'Tap in order', digits: ['1', '2', '3', '4'], rtl: false },
};
const CUSTOM_PROMPTS = new Map<string, PromptSpec>();

/** Language of the prompt drawn into the `icons` picture (`en`, `fa`, or any registered locale). */
export type PromptLocale = 'en' | 'fa' | (string & {});

/**
 * Registers a custom server-side prompt for the `icons` puzzle (optionally with extra glyph
 * outlines). Unknown locales fall back to `en`.
 */
export function registerPromptLocale(code: string, spec: PromptSpec): void {
  const key = code.trim().toLowerCase();
  if (key === '') return;
  if (spec.glyphs !== undefined) registerPromptGlyphs(spec.glyphs);
  CUSTOM_PROMPTS.set(key, spec);
}

function resolvePrompt(locale: PromptLocale): PromptSpec {
  const key = locale.trim().toLowerCase();
  const primary = key.split('-')[0] ?? key;
  return (
    CUSTOM_PROMPTS.get(key) ??
    CUSTOM_PROMPTS.get(primary) ??
    (primary === 'fa' ? PROMPTS.fa : PROMPTS.en)
  );
}

/** Warp used on the prompt text: smooth, small, different every time. */
function textWarp(rng: Rng): (x: number, y: number) => Point {
  const ax = rng.between(0.4, 1.0);
  const ay = rng.between(0.4, 1.0);
  const fx = rng.between(0.08, 0.16);
  const fy = rng.between(0.08, 0.16);
  const px = rng.between(0, Math.PI * 2);
  const py = rng.between(0, Math.PI * 2);
  return (x, y) => ({ x: x + ax * Math.sin(y * fy + px), y: y + ay * Math.sin(x * fx + py) });
}

/** Legend geometry: margin from the picture edge, width of one numbered icon, smallest gap. */
const LEGEND_MARGIN = 10;
const LEGEND_ITEM = 48;
const LEGEND_MIN_GAP = 4;
const LEGEND_MAX_GAP = 9;
const LEGEND_TEXT_GAP = 8;

export interface LegendItem {
  digitX: number;
  iconX: number;
  /** Box the item occupies (digit and icon with its outline). */
  left: number;
  right: number;
}

/**
 * Places the prompt text and the numbered icons in the strip so everything stays inside the
 * margins: the text shrinks (down to 14) if it does not fit next to all the items, and the gap
 * between items is clamped to 0..9. Persian: text at the right, items leftwards; English mirrored.
 */
export function legendLayout(
  locale: PromptLocale,
  count: number,
  textWidth: (fontSize: number) => number,
): { fontSize: number; textLeft: number; items: LegendItem[] } {
  const rtl = resolvePrompt(locale).rtl === true;
  const room = ICONS_WIDTH - 2 * LEGEND_MARGIN - LEGEND_TEXT_GAP - count * LEGEND_ITEM;
  let fontSize = 19;
  while (fontSize > 14 && textWidth(fontSize) + (count - 1) * LEGEND_MIN_GAP > room) {
    fontSize -= 0.5;
  }
  const width = textWidth(fontSize);
  const gap = Math.min(LEGEND_MAX_GAP, Math.max(0, (room - width) / Math.max(1, count - 1)));
  const textLeft = rtl ? ICONS_WIDTH - LEGEND_MARGIN - width : LEGEND_MARGIN;
  let cursor = rtl ? textLeft - LEGEND_TEXT_GAP : textLeft + width + LEGEND_TEXT_GAP;
  const items: LegendItem[] = [];
  for (let index = 0; index < count; index += 1) {
    if (rtl) {
      items.push({
        digitX: cursor - 12,
        iconX: cursor - 31,
        left: cursor - LEGEND_ITEM,
        right: cursor,
      });
      cursor -= LEGEND_ITEM + gap;
    } else {
      items.push({ digitX: cursor, iconX: cursor + 31, left: cursor, right: cursor + LEGEND_ITEM });
      cursor += LEGEND_ITEM + gap;
    }
  }
  return { fontSize, textLeft, items };
}

/**
 * Ordered icon click: a prompt strip (Persian text and the icons to tap, numbered, all rasterised
 * into the picture) above a busy scene that contains the targets among decoys. The expected taps
 * are the target centres in order. Targets and decoys all have different shapes, so the order
 * never depends on colour alone.
 */
export function generateIcons(rng: Rng, locale: PromptLocale = 'fa'): GeneratedPuzzle {
  const { text: PROMPT, digits: DIGITS } = resolvePrompt(locale);
  const image = new Raster(ICONS_WIDTH, ICONS_HEIGHT);
  paintBackground(image, rng);
  // The prompt strip: a calm light panel.
  const stripBase = hsl(rng.between(0, 360), 0.25, 0.94);
  drawPolygons(
    image,
    [
      [
        { x: 0, y: 0 },
        { x: ICONS_WIDTH, y: 0 },
        { x: ICONS_WIDTH, y: ICONS_STRIP },
        { x: 0, y: ICONS_STRIP },
      ],
    ],
    stripBase,
  );
  image.addGrain(rng.pixelNoise(), 4);

  const count = rng.int(3, 4);
  const kinds = rng.shuffle(allowedGlyphs(rng.style, ICON_KINDS));
  const hue = rng.between(0, 360);
  const targets: Icon[] = kinds.slice(0, count).map((kind, index) => ({
    kind,
    color: iconColor(rng, hue + index * (360 / count)),
  }));
  const decoys: Icon[] = kinds
    .slice(count, count + rng.int(3, 4))
    .map((kind) => ({ kind, color: iconColor(rng, rng.between(0, 360)) }));

  // Persian reads right to left: the text at the right edge, then the numbered icons leftwards.
  // English reads left to right: the text at the left edge, then the icons rightwards.
  const textColor: Rgb = [28, 36, 60];
  const legend = legendLayout(
    locale,
    count,
    (size) => layoutText(PROMPT, 0, 0, size, (x, y) => ({ x, y })).width,
  );
  const text = layoutText(PROMPT, legend.textLeft, 29, legend.fontSize, textWarp(rng));
  drawPolygons(image, text.contours, textColor);
  targets.forEach((icon, index) => {
    const slot = legend.items[index] as LegendItem;
    // The number comes first in reading order, then the icon it stands for.
    const digit = layoutText(DIGITS[index] as string, slot.digitX, 31, 17, textWarp(rng));
    drawIcon(image, icon, slot.iconX, ICONS_STRIP / 2, 12, 0, false, rng.style);
    drawPolygons(image, digit.contours, textColor);
  });

  // The scene: targets and decoys at random non-overlapping places.
  const placed: { x: number; y: number }[] = [];
  const place = (): { x: number; y: number } => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const candidate = {
        x: rng.between(26, ICONS_WIDTH - 26),
        y: rng.between(ICONS_STRIP + 26, ICONS_HEIGHT - 26),
      };
      if (placed.every((other) => Math.hypot(other.x - candidate.x, other.y - candidate.y) > 50)) {
        placed.push(candidate);
        return candidate;
      }
    }
    throw new Error('no room for the icons');
  };
  const targetSpots = targets.map(() => place());
  const decoySpots = decoys.map(() => place());
  // Lines behind the icons; a few more in front (low opacity) break up clean segmentation.
  for (let index = 0; index < 4; index += 1) {
    drawLine(
      image,
      { x: rng.between(0, ICONS_WIDTH), y: rng.between(ICONS_STRIP, ICONS_HEIGHT) },
      { x: rng.between(0, ICONS_WIDTH), y: rng.between(ICONS_STRIP, ICONS_HEIGHT) },
      rng.between(1.5, 3),
      hsl(rng.between(0, 360), 0.6, 0.5),
      0.5,
    );
  }
  const radius = (): number => rng.between(15, 18.5);
  decoys.forEach((icon, index) => {
    const spot = decoySpots[index] as { x: number; y: number };
    drawIcon(image, icon, spot.x, spot.y, radius(), rng.between(-0.7, 0.7), false, rng.style);
  });
  targets.forEach((icon, index) => {
    const spot = targetSpots[index] as { x: number; y: number };
    drawIcon(image, icon, spot.x, spot.y, radius(), rng.between(-0.7, 0.7), false, rng.style);
  });
  for (let index = 0; index < 3; index += 1) {
    drawLine(
      image,
      { x: rng.between(0, ICONS_WIDTH), y: rng.between(ICONS_STRIP, ICONS_HEIGHT) },
      { x: rng.between(0, ICONS_WIDTH), y: rng.between(ICONS_STRIP, ICONS_HEIGHT) },
      rng.between(0.8, 1.6),
      [255, 255, 255],
      0.3,
    );
  }

  snapToPalette(image, true, rng.style.ditherPhase);
  return {
    type: 'icons',
    image: encodeIndexedPng(image),
    width: ICONS_WIDTH,
    height: ICONS_HEIGHT,
    count,
    answer: {
      kind: 'icons',
      targets: targetSpots.map((spot) => ({ x: Math.round(spot.x), y: Math.round(spot.y) })),
      tolerance: ICONS_TOLERANCE,
    },
  };
}
