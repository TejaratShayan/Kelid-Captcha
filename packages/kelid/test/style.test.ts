import { describe, expect, it } from 'vitest';
import {
  createKelid,
  DEFAULT_STYLE,
  defaultStyleSecret,
  deriveStyle,
  KELID_TYPES,
  memoryStore,
  STYLE_BOUNDS,
  type StyleProfile,
} from '../src/index.js';
import { generateIcons } from '../src/puzzle/icons.js';
import { SCENE_FAMILIES } from '../src/puzzle/families.js';
import { generateSlider } from '../src/puzzle/slider.js';
import { generatePair } from '../src/puzzle/pair.js';
import { generateShadow } from '../src/puzzle/shadow.js';
import { generateSwap } from '../src/puzzle/swap.js';
import { generateRotate } from '../src/puzzle/rotate.js';
import { generateRing } from '../src/puzzle/ring.js';
import { generateGobang } from '../src/puzzle/gobang.js';
import { generateOdd } from '../src/puzzle/odd.js';
import { generateScale } from '../src/puzzle/scale.js';
import { generateKeypath } from '../src/puzzle/keypath.js';
import { Rng } from '../src/puzzle/rng.js';
import { SECRET } from './support.js';

const within = (value: number, [low, high]: readonly [number, number]) => {
  expect(value).toBeGreaterThanOrEqual(low);
  expect(value).toBeLessThanOrEqual(high);
};
const rangeWithin = (range: readonly [number, number], bounds: readonly [number, number]) => {
  expect(range[0]).toBeLessThanOrEqual(range[1]);
  within(range[0], bounds);
  within(range[1], bounds);
};

/** Every derived value must stay inside the human-friendly envelope. */
function expectHumanFriendly(style: StyleProfile) {
  const b = STYLE_BOUNDS;
  within(style.hueShift, [0, 360]);
  within(style.hueGamma, b.hueGamma);
  rangeWithin(style.paletteSpread, b.paletteSpread);
  rangeWithin(style.paletteSaturation, b.paletteSaturation);
  rangeWithin(style.paletteLightness, b.paletteLightness);
  rangeWithin(style.cloudAmplitude, b.cloudAmplitude);
  rangeWithin(style.cloudCell, b.cloudCell);
  within(style.lineCount[0], b.lineCount);
  within(style.lineCount[1], b.lineCount);
  expect(style.lineCount[0]).toBeLessThanOrEqual(style.lineCount[1]);
  rangeWithin(style.lineWidth, b.lineWidth);
  rangeWithin(style.lineOpacity, b.lineOpacity);
  rangeWithin(style.grain, b.grain);
  expect(Number.isInteger(style.ditherPhase)).toBe(true);
  within(style.ditherPhase, [0, 15]);
  rangeWithin(style.glyphSaturation, b.glyphSaturation);
  rangeWithin(style.glyphLightness, b.glyphLightness);
  within(style.glyphHueJitter, b.glyphHueJitter);
  expect([1, 2]).toContain(style.glyphOutline);
  within(style.glyphShadow.dx, b.glyphShadowDx);
  within(style.glyphShadow.dy, b.glyphShadowDy);
  expect(Number.isInteger(style.glyphShadow.dx) && Number.isInteger(style.glyphShadow.dy)).toBe(
    true,
  );
  within(style.glyphShadow.opacity, b.glyphShadowOpacity);
  within(style.droppedGlyphs.length, b.droppedGlyphs);
  within(style.decoyVariation, b.decoyVariation);
  for (const family of SCENE_FAMILIES) within(style.familyWeights[family], b.familyWeight);
}

describe('style secret', () => {
  it('is deterministic: the same secret gives the same style', () => {
    expect(deriveStyle('one')).toEqual(deriveStyle('one'));
  });

  it('different style secrets give different style parameters', () => {
    const styles = Array.from({ length: 12 }, (_, i) => deriveStyle(`deployment-${i}`));
    const serialised = new Set(styles.map((style) => JSON.stringify(style)));
    expect(serialised.size).toBe(12);
    // And the individual knobs vary, not just one of them.
    const picks: ((s: StyleProfile) => unknown)[] = [
      (s: StyleProfile) => s.hueShift,
      (s: StyleProfile) => s.paletteSaturation[0],
      (s: StyleProfile) => s.grain[1],
      (s: StyleProfile) => s.ditherPhase,
      (s: StyleProfile) => s.glyphLightness[0],
      (s: StyleProfile) => s.decoyVariation,
      (s: StyleProfile) => s.familyWeights.landscape,
      (s: StyleProfile) => s.droppedGlyphs.join(','),
    ];
    for (const pick of picks) {
      expect(new Set(styles.map(pick)).size).toBeGreaterThan(2);
    }
    expect(styles.some((style) => JSON.stringify(style) === JSON.stringify(DEFAULT_STYLE))).toBe(
      false,
    );
  });

  it('every derived style stays inside the human-friendly bounds', () => {
    for (let i = 0; i < 300; i += 1) expectHumanFriendly(deriveStyle(`bounds-${i}`));
    expectHumanFriendly(DEFAULT_STYLE);
    expect(STYLE_BOUNDS.minGlyphs).toBeLessThanOrEqual(28 - STYLE_BOUNDS.droppedGlyphs[1]);
  });

  it('derives the default from the main secret (HKDF), without exposing it', () => {
    const derived = defaultStyleSecret(SECRET);
    expect(derived).toMatch(/^[0-9a-f]{64}$/);
    expect(derived).not.toContain(SECRET);
    expect(defaultStyleSecret(SECRET)).toBe(derived);
    expect(defaultStyleSecret(`${SECRET}x`)).not.toBe(derived);
    const store = memoryStore();
    const a = createKelid({ secret: SECRET, store });
    const b = createKelid({ secret: SECRET, store });
    const c = createKelid({ secret: SECRET, store, styleSecret: 'explicit' });
    expect(a.style).toEqual(b.style);
    expect(a.style).toEqual(deriveStyle(derived));
    expect(c.style).toEqual(deriveStyle('explicit'));
    expect(c.style).not.toEqual(a.style);
  });

  it('puzzles of every type draw and stay valid under many styles', () => {
    const generators = [
      generateSlider,
      generateRotate,
      generateSwap,
      generatePair,
      generateShadow,
      generateIcons,
      generateRing,
      generateGobang,
      generateOdd,
      generateScale,
      generateKeypath,
    ];
    for (let i = 0; i < 6; i += 1) {
      const style = deriveStyle(`draw-${i}`);
      for (const generate of generators) {
        const puzzle = generate(new Rng(style));
        expect(puzzle.image.length).toBeGreaterThan(500);
        expect(puzzle.image.length + (puzzle.piece?.length ?? 0)).toBeLessThan(80 * 1024);
      }
    }
    expect(KELID_TYPES).toHaveLength(11);
  });

  it('changes the statistics of the pictures (mean colour differs between installations)', () => {
    const mean = (style: StyleProfile) => {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < 12; i += 1) {
        const rng = new Rng(style);
        const puzzle = generateRotate(rng);
        // Compare encoded sizes as a cheap proxy of grain/texture statistics.
        sum += puzzle.image.length;
        n += 1;
      }
      return sum / n;
    };
    const sizes = Array.from({ length: 6 }, (_, i) => mean(deriveStyle(`stat-${i}`)));
    expect(new Set(sizes.map((size) => Math.round(size / 50))).size).toBeGreaterThan(1);
  });

  it('draws the icons prompt in both languages', () => {
    const fa = generateIcons(new Rng(), 'fa');
    const en = generateIcons(new Rng(), 'en');
    expect(fa.width).toBe(en.width);
    expect(fa.image.length).toBeGreaterThan(500);
    expect(en.image.length).toBeGreaterThan(500);
  });
});
