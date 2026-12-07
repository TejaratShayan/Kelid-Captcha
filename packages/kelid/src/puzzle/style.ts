import { createHmac, hkdfSync } from 'node:crypto';
import { SCENE_FAMILIES, type SceneFamily } from './families.js';
import { ICON_KINDS, type IconKind } from './shapes.js';

/** An inclusive numeric range. */
export type Range = readonly [number, number];

/**
 * The look of one installation. Every number below is drawn once per `styleSecret` (see
 * `deriveStyle`) inside the bounds of `STYLE_BOUNDS`, so two deployments produce pictures with
 * different statistics (colour distribution, scene mix, grain, dithering, glyph set and outline)
 * while every puzzle stays equally readable for a person. The profile never changes what a
 * puzzle asks, how it is judged or how random its layout is.
 */
export interface StyleProfile {
  /** Rotation (degrees) of the palette hue distribution. */
  readonly hueShift: number;
  /** Skew of the base hue distribution (1 = uniform). */
  readonly hueGamma: number;
  /** Half-width (degrees) of the palette around its base hue. */
  readonly paletteSpread: Range;
  readonly paletteSaturation: Range;
  readonly paletteLightness: Range;
  /** Relative frequency of every scene family (all stay possible). */
  readonly familyWeights: Readonly<Record<SceneFamily, number>>;
  readonly cloudAmplitude: Range;
  readonly cloudCell: Range;
  readonly lineCount: readonly [number, number];
  readonly lineWidth: Range;
  readonly lineOpacity: Range;
  /** Per-pixel grain amplitude of the scene (levels). */
  readonly grain: Range;
  /** Offset into the 4x4 ordered-dither matrix (0..15). */
  readonly ditherPhase: number;
  readonly glyphSaturation: Range;
  readonly glyphLightness: Range;
  /** Hue jitter (degrees) between glyph colours of one set. */
  readonly glyphHueJitter: number;
  /** Blur radius (whole pixels, 1-2) that makes the white outline of a glyph. */
  readonly glyphOutline: number;
  /** Offset (whole pixels) and opacity of the glyph drop shadow. */
  readonly glyphShadow: { readonly dx: number; readonly dy: number; readonly opacity: number };
  /** Glyph kinds this installation never draws (the rest still has plenty to choose from). */
  readonly droppedGlyphs: readonly IconKind[];
  /** Scales how far decoys deviate from the true shape (1 = the default). */
  readonly decoyVariation: number;
}

/** Hard limits of every derived value: the "human-friendly" envelope the tests enforce. */
export const STYLE_BOUNDS = {
  hueGamma: [0.8, 1.3],
  paletteSpread: [20, 95],
  paletteSaturation: [0.3, 0.9],
  paletteLightness: [0.28, 0.78],
  familyWeight: [0.5, 1.6],
  cloudAmplitude: [8, 28],
  cloudCell: [8, 32],
  lineCount: [3, 9],
  lineWidth: [0.7, 2.6],
  lineOpacity: [0.12, 0.45],
  grain: [5, 13],
  glyphSaturation: [0.6, 0.98],
  glyphLightness: [0.38, 0.54],
  glyphHueJitter: [6, 10],
  glyphOutline: [1, 2],
  glyphShadowDx: [0, 2],
  glyphShadowDy: [1, 3],
  glyphShadowOpacity: [0.35, 0.55],
  droppedGlyphs: [0, 3],
  decoyVariation: [0.92, 1.08],
  /** At least this many glyphs always remain. */
  minGlyphs: 24,
} as const;

/** The neutral profile: the look of the unmodified generator (also used by tests). */
export const DEFAULT_STYLE: StyleProfile = {
  hueShift: 0,
  hueGamma: 1,
  paletteSpread: [25, 90],
  paletteSaturation: [0.35, 0.85],
  paletteLightness: [0.3, 0.75],
  familyWeights: Object.fromEntries(SCENE_FAMILIES.map((family) => [family, 1])) as Record<
    SceneFamily,
    number
  >,
  cloudAmplitude: [10, 26],
  cloudCell: [10, 30],
  lineCount: [4, 8],
  lineWidth: [0.8, 2.4],
  lineOpacity: [0.15, 0.4],
  grain: [6, 12],
  ditherPhase: 0,
  glyphSaturation: [0.65, 0.95],
  glyphLightness: [0.4, 0.52],
  glyphHueJitter: 8,
  glyphOutline: 1,
  glyphShadow: { dx: 1, dy: 2, opacity: 0.45 },
  droppedGlyphs: [],
  decoyVariation: 1,
};

/** Deterministic stream of floats in [0, 1) from a secret (HMAC-SHA256 in counter mode). */
class SecretStream {
  #counter = 0;
  #block = Buffer.alloc(0);
  #at = 0;

  constructor(private readonly key: Buffer) {}

  float(): number {
    if (this.#at + 4 > this.#block.length) {
      this.#block = createHmac('sha256', this.key)
        .update(`kelid/style/v1/${this.#counter}`)
        .digest();
      this.#counter += 1;
      this.#at = 0;
    }
    const value = this.#block.readUInt32BE(this.#at);
    this.#at += 4;
    return value / 0x1_0000_0000;
  }

  between(min: number, max: number): number {
    return min + this.float() * (max - min);
  }
}

const clamp = (value: number, [low, high]: Range): number => Math.min(high, Math.max(low, value));

/**
 * The default style secret of an installation: derived from the main `secret` with HKDF, so one
 * secret is enough and a leaked style secret does not reveal the signing key.
 */
export function defaultStyleSecret(secret: string): string {
  return Buffer.from(
    hkdfSync('sha256', Buffer.from(secret), Buffer.alloc(0), 'kelid/style-secret/v1', 32),
  ).toString('hex');
}

/** Draws the style of an installation from its style secret (pure: same secret, same style). */
export function deriveStyle(styleSecret: string): StyleProfile {
  const stream = new SecretStream(Buffer.from(styleSecret));
  const bounds = STYLE_BOUNDS;
  const base = DEFAULT_STYLE;
  const pairRange = (range: Range, limit: Range, spread: number): Range => [
    clamp(range[0] + stream.between(-spread, spread), limit),
    clamp(range[1] + stream.between(-spread, spread), limit),
  ];
  const ordered = (range: Range): Range => (range[0] <= range[1] ? range : [range[1], range[0]]);
  const widen = (range: Range, minWidth: number, limit: Range): Range => {
    if (range[1] - range[0] >= minWidth) return range;
    const low = Math.max(limit[0], range[0] - minWidth / 2);
    return [low, Math.min(limit[1], low + minWidth)];
  };

  const familyWeights = Object.fromEntries(
    SCENE_FAMILIES.map((family) => [family, stream.between(...bounds.familyWeight)]),
  ) as Record<SceneFamily, number>;

  const dropped = new Set<IconKind>();
  const dropCount = Math.floor(stream.between(0, bounds.droppedGlyphs[1] + 1));
  while (dropped.size < dropCount && ICON_KINDS.length - dropped.size > bounds.minGlyphs) {
    dropped.add(ICON_KINDS[Math.floor(stream.float() * ICON_KINDS.length)] as IconKind);
  }

  return {
    hueShift: stream.between(0, 360),
    hueGamma: stream.between(...bounds.hueGamma),
    paletteSpread: widen(
      ordered(pairRange(base.paletteSpread, bounds.paletteSpread, 12)),
      40,
      bounds.paletteSpread,
    ),
    paletteSaturation: widen(
      ordered(pairRange(base.paletteSaturation, bounds.paletteSaturation, 0.08)),
      0.35,
      bounds.paletteSaturation,
    ),
    paletteLightness: widen(
      ordered(pairRange(base.paletteLightness, bounds.paletteLightness, 0.06)),
      0.3,
      bounds.paletteLightness,
    ),
    familyWeights,
    cloudAmplitude: widen(
      ordered(pairRange(base.cloudAmplitude, bounds.cloudAmplitude, 3)),
      8,
      bounds.cloudAmplitude,
    ),
    cloudCell: widen(ordered(pairRange(base.cloudCell, bounds.cloudCell, 4)), 12, bounds.cloudCell),
    lineCount: [
      Math.round(clamp(base.lineCount[0] + stream.between(-1, 1), bounds.lineCount)),
      Math.round(clamp(base.lineCount[1] + stream.between(-1, 1), bounds.lineCount)),
    ].sort((a, b) => (a as number) - (b as number)) as [number, number],
    lineWidth: widen(
      ordered(pairRange(base.lineWidth, bounds.lineWidth, 0.25)),
      0.8,
      bounds.lineWidth,
    ),
    lineOpacity: widen(
      ordered(pairRange(base.lineOpacity, bounds.lineOpacity, 0.05)),
      0.12,
      bounds.lineOpacity,
    ),
    grain: widen(ordered(pairRange(base.grain, bounds.grain, 1.5)), 4, bounds.grain),
    ditherPhase: Math.floor(stream.between(0, 16)),
    glyphSaturation: widen(
      ordered(pairRange(base.glyphSaturation, bounds.glyphSaturation, 0.05)),
      0.2,
      bounds.glyphSaturation,
    ),
    glyphLightness: widen(
      ordered(pairRange(base.glyphLightness, bounds.glyphLightness, 0.03)),
      0.1,
      bounds.glyphLightness,
    ),
    glyphHueJitter: stream.between(...bounds.glyphHueJitter),
    glyphOutline: stream.float() < 0.7 ? 1 : 2,
    glyphShadow: {
      dx: Math.floor(stream.between(bounds.glyphShadowDx[0], bounds.glyphShadowDx[1] + 1)),
      dy: Math.floor(stream.between(bounds.glyphShadowDy[0], bounds.glyphShadowDy[1] + 1)),
      opacity: stream.between(...bounds.glyphShadowOpacity),
    },
    droppedGlyphs: [...dropped],
    decoyVariation: stream.between(...bounds.decoyVariation),
  };
}

/** The glyph kinds of `kinds` this style draws (never fewer than `minKeep` of them). */
export function allowedGlyphs<T extends IconKind>(
  style: StyleProfile,
  kinds: readonly T[],
  minKeep = 8,
): readonly T[] {
  const kept = kinds.filter((kind) => !style.droppedGlyphs.includes(kind));
  return kept.length >= minKeep ? kept : kinds;
}
