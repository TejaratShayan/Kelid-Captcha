import { drawIcon, iconColor } from './glyph.js';
import { scatter, type Spot } from './layout.js';
import { encodeIndexedPng, snapToPalette } from './png.js';
import { Raster } from './raster.js';
import { drawLine, paintBackground } from './scene.js';
import { allowedGlyphs } from './style.js';
import { HANDED_KINDS, ICON_KINDS, ORIENTED_KINDS, type IconKind } from './shapes.js';
import type { Rng } from './rng.js';
import type { GeneratedPuzzle } from './types.js';

export const PAIR_WIDTH = 360;
export const PAIR_HEIGHT = 240;
/** Accepted distance between a tap and a twin's centre (the glyphs have a radius of 15-19). */
export const PAIR_TOLERANCE = 18;
/** Shapes in the picture: blind odds are 1 in C(9, 2) = 36. */
export const PAIR_OBJECTS = 9;

interface Item {
  readonly kind: IconKind;
  readonly angle: number;
  readonly mirror: boolean;
  readonly radius: number;
}

/** The smallest turn (radians) between two decoys' and the twins' orientation. */
const MIN_TURN = (120 * Math.PI) / 180;

/**
 * Pair: nine shapes, two of which are identical (same glyph, same way up, same handedness; the
 * colours are random and never match). Two look-alikes share the twins' glyph but are turned by
 * at least 120 degrees or mirrored (clearly different to a person, still a trap for a matcher that
 * ignores pose), so the user has to compare shape and direction, never colour.
 * The remaining shapes are different glyphs in random poses. The answer is the two twin centres,
 * in either order.
 */
export function generatePair(rng: Rng): GeneratedPuzzle {
  const image = new Raster(PAIR_WIDTH, PAIR_HEIGHT);
  paintBackground(image, rng);

  const kind = rng.pick(allowedGlyphs(rng.style, ORIENTED_KINDS));
  const handed = HANDED_KINDS.includes(kind);
  const angle = rng.between(-0.5, 0.5) + rng.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]);
  const mirror = handed && rng.chance(0.5);
  const base = rng.between(15.5, 18);
  const items: Item[] = [
    { kind, angle, mirror, radius: base + rng.between(-1.2, 1.2) },
    { kind, angle, mirror, radius: base + rng.between(-1.2, 1.2) },
  ];
  // Look-alikes: the same glyph turned away from the twins' pose (and mirrored when it is handed).
  const turns = rng.shuffle([1, -1]);
  for (const sign of turns) {
    const extra = rng.between(MIN_TURN, Math.PI);
    items.push({
      kind,
      angle: angle + sign * extra,
      mirror: handed && rng.chance(0.5) ? !mirror : mirror,
      radius: base + rng.between(-1.5, 1.5),
    });
  }
  const others = rng
    .shuffle(allowedGlyphs(rng.style, ICON_KINDS).filter((candidate) => candidate !== kind))
    .slice(0, PAIR_OBJECTS - items.length);
  for (const other of others) {
    items.push({
      kind: other,
      angle: rng.between(-Math.PI, Math.PI),
      mirror: HANDED_KINDS.includes(other) && rng.chance(0.5),
      radius: base + rng.between(-1.5, 1.5),
    });
  }

  // Twins must be far apart and every spot spaced; shuffle the items over the spots.
  let spots: Spot[] = [];
  let twins: [Spot, Spot] | undefined;
  for (let layout = 0; layout < 20 && twins === undefined; layout += 1) {
    spots = scatter(
      rng,
      PAIR_OBJECTS,
      { left: 26, top: 26, right: PAIR_WIDTH - 26, bottom: PAIR_HEIGHT - 26 },
      54,
    );
    // Any two spots far enough apart may hold the twins (picked at random, then moved to the
    // first two places): checking only spots 0 and 1 failed whole layouts for no reason.
    const far: [number, number][] = [];
    for (let a = 0; a < spots.length; a += 1) {
      for (let b = a + 1; b < spots.length; b += 1) {
        const p = spots[a] as Spot;
        const q = spots[b] as Spot;
        // Measured on the rounded points the answer stores, so the stored twins are > 90 apart.
        const dx = Math.round(p.x) - Math.round(q.x);
        const dy = Math.round(p.y) - Math.round(q.y);
        if (Math.hypot(dx, dy) > 90) far.push([a, b]);
      }
    }
    if (far.length === 0) continue;
    const [a, b] = far[rng.int(0, far.length - 1)] as [number, number];
    const rest = spots.filter((_, index) => index !== a && index !== b);
    spots = [spots[a] as Spot, spots[b] as Spot, ...rest];
    twins = [spots[0] as Spot, spots[1] as Spot];
  }
  if (twins === undefined) throw new Error('pair twins could not be placed');

  const hue = rng.between(0, 360);
  for (let index = 0; index < 4; index += 1) {
    drawLine(
      image,
      { x: rng.between(0, PAIR_WIDTH), y: rng.between(0, PAIR_HEIGHT) },
      { x: rng.between(0, PAIR_WIDTH), y: rng.between(0, PAIR_HEIGHT) },
      rng.between(1.5, 3),
      iconColor(rng, hue + 140),
      0.45,
    );
  }
  // Draw the decoys first, the twins last (a twin is never hidden under another shape).
  const order = items.map((_, index) => index).reverse();
  for (const index of order) {
    const item = items[index] as Item;
    const spot = spots[index] as Spot;
    drawIcon(
      image,
      { kind: item.kind, color: iconColor(rng, rng.between(0, 360)) },
      spot.x,
      spot.y,
      item.radius,
      item.angle,
      item.mirror,
      rng.style,
    );
  }
  snapToPalette(image, true, rng.style.ditherPhase);
  const [first, second] = twins;
  return {
    type: 'pair',
    image: encodeIndexedPng(image),
    width: PAIR_WIDTH,
    height: PAIR_HEIGHT,
    count: 2,
    answer: {
      kind: 'pair',
      targets: [
        { x: Math.round(first.x), y: Math.round(first.y) },
        { x: Math.round(second.x), y: Math.round(second.y) },
      ],
      tolerance: PAIR_TOLERANCE,
    },
  };
}
