import { PROMPT_GLYPHS, type PromptGlyph } from './prompt-glyphs.js';
import type { Point } from './raster.js';

const EXTRA_GLYPHS = new Map<number, PromptGlyph>();

/** Registers additional glyph outlines (keyed by Unicode code point) for custom `icons` prompts. */
export function registerPromptGlyphs(glyphs: Readonly<Record<number, PromptGlyph>>): void {
  for (const [code, glyph] of Object.entries(glyphs)) {
    EXTRA_GLYPHS.set(Number(code), glyph);
  }
}

/** Arabic Presentation Forms of the letters the prompts use: [isolated, final, initial, medial]. */
const FORMS: Record<string, readonly [number, number, number | null, number | null]> = {
  ب: [0xfe8f, 0xfe90, 0xfe91, 0xfe92],
  ت: [0xfe95, 0xfe96, 0xfe97, 0xfe98],
  ر: [0xfead, 0xfeae, null, null],
  س: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4],
  ل: [0xfedd, 0xfede, 0xfedf, 0xfee0],
  م: [0xfee1, 0xfee2, 0xfee3, 0xfee4],
  ن: [0xfee5, 0xfee6, 0xfee7, 0xfee8],
  ه: [0xfee9, 0xfeea, 0xfeeb, 0xfeec],
  د: [0xfea9, 0xfeaa, null, null],
  ی: [0xfbfc, 0xfbfd, 0xfbfe, 0xfbff],
  ک: [0xfb8e, 0xfb8f, 0xfb90, 0xfb91],
};

/**
 * Minimal contextual shaping for the fixed prompt phrases: picks the presentation form of each
 * letter from its neighbours and returns the code points in VISUAL (left to right) order. Letters
 * outside the table (spaces, digits) pass through unshaped.
 */
export function shapePersian(text: string): number[] {
  const chars = [...text];
  const joinsNext = (char: string | undefined): boolean => {
    const forms = char === undefined ? undefined : FORMS[char];
    return forms !== undefined && forms[2] !== null;
  };
  const isLetter = (char: string | undefined): boolean =>
    char !== undefined && FORMS[char] !== undefined;
  const logical = chars.map((char, index) => {
    const forms = FORMS[char];
    if (forms === undefined) return char.codePointAt(0) as number;
    const prev = joinsNext(chars[index - 1]);
    const next = isLetter(chars[index + 1]) && forms[2] !== null;
    const form = prev && next ? forms[3] : prev ? forms[1] : next ? forms[2] : forms[0];
    return form ?? forms[0];
  });
  return logical.reverse();
}

export interface TextLayout {
  readonly contours: Point[][];
  readonly width: number;
}

/** Outline of a glyph at `size`, relative to its origin. Unknown glyphs are blank. */
function glyphOutline(codePoint: number, size: number): { contours: Point[][]; advance: number } {
  const glyph = EXTRA_GLYPHS.get(codePoint) ?? PROMPT_GLYPHS[codePoint] ?? PROMPT_GLYPHS[0x20];
  if (glyph === undefined) return { contours: [], advance: size * 0.3 };
  const contours = glyph.c.map((flat) => {
    const points: Point[] = [];
    for (let at = 0; at < flat.length; at += 2) {
      points.push({ x: (flat[at] as number) * size, y: (flat[at + 1] as number) * size });
    }
    return points;
  });
  return { contours, advance: glyph.a * size };
}

/**
 * Lays `text` out as glyph outlines (visual left to right; Persian is pre-shaped by
 * `shapePersian`) with its left edge at `x` and its baseline at `baseline`. `warp` displaces
 * every point by a smooth random function so the line is not an exact copy of the font outlines.
 * Nothing here is text in the output image: the result is rasterised.
 */
export function layoutText(
  text: string,
  x: number,
  baseline: number,
  size: number,
  warp: (x: number, y: number) => Point,
): TextLayout {
  const contours: Point[][] = [];
  let pen = x;
  const rtl = /[\u0600-\u06ff]/.test(text);
  const order = rtl ? shapePersian(text) : [...text].map((char) => char.codePointAt(0) as number);
  for (const codePoint of order) {
    const glyph = glyphOutline(codePoint, size);
    for (const contour of glyph.contours) {
      contours.push(contour.map((p) => warp(pen + p.x, baseline + p.y)));
    }
    pen += glyph.advance;
  }
  return { contours, width: pen - x };
}
