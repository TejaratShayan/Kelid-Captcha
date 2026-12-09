import { circlePoints, fillPolygons, type Mask, type Point, place } from './raster.js';
import type { Rng } from './rng.js';

export interface Frame {
  readonly x0: number;
  readonly y0: number;
  readonly width: number;
  readonly height: number;
}

/** Shapes a user can tell apart at a glance (also without colour). */
export const ICON_KINDS = [
  'star',
  'heart',
  'triangle',
  'diamond',
  'ring',
  'cross',
  'moon',
  'hexagon',
  'arrow',
  'drop',
  'bolt',
  'house',
  'tree',
  'fish',
  'leaf',
  'flag',
  'boat',
  'cloud',
  'bell',
  'key',
  'mug',
  'umbrella',
  'sun',
  'flower',
  'hourglass',
  'pentagon',
  'octagon',
  'chevron',
  'crown',
  'rocket',
  'plane',
  'anchor',
  'camera',
  'shield',
  'trophy',
  'musicNote',
  'wrench',
  'butterfly',
  'lamp',
  'magnet',
] as const;
export type IconKind = (typeof ICON_KINDS)[number];

/** Glyphs that look different when turned by 70 degrees or more (no near-symmetric shapes). */
export const ORIENTED_KINDS: readonly IconKind[] = [
  'arrow',
  'moon',
  'heart',
  'drop',
  'bolt',
  'house',
  'tree',
  'fish',
  'leaf',
  'flag',
  'boat',
  'bell',
  'key',
  'mug',
  'umbrella',
  'chevron',
  'cloud',
  'crown',
  'rocket',
  'plane',
  'anchor',
  'camera',
  'shield',
  'trophy',
  'musicNote',
  'wrench',
  'butterfly',
  'lamp',
  'magnet',
];

/** Oriented glyphs whose mirror image differs from them (not left-right symmetric). */
export const HANDED_KINDS: readonly IconKind[] = [
  'moon',
  'fish',
  'leaf',
  'flag',
  'boat',
  'key',
  'mug',
  'chevron',
  'bolt',
  'umbrella',
  'musicNote',
  'wrench',
];

const unit = (points: readonly [number, number][]): Point[] => points.map(([x, y]) => ({ x, y }));

function regular(sides: number, rotation = -Math.PI / 2): Point[] {
  return Array.from({ length: sides }, (_, index) => {
    const angle = rotation + (index / sides) * Math.PI * 2;
    return { x: Math.cos(angle), y: Math.sin(angle) };
  });
}

function star(points: number, inner: number): Point[] {
  return Array.from({ length: points * 2 }, (_, index) => {
    const angle = -Math.PI / 2 + (index / (points * 2)) * Math.PI * 2;
    const radius = index % 2 === 0 ? 1 : inner;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
}

function heart(): Point[] {
  return Array.from({ length: 48 }, (_, index) => {
    const t = (index / 48) * Math.PI * 2;
    return {
      x: (16 * Math.sin(t) ** 3) / 16,
      y:
        -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16 +
        0.1,
    };
  });
}

function drop(): Point[] {
  const body = circlePoints(0, 0.3, 0.7, 28);
  // The tip joins the circle tangentially: start the loop at the circle point after the tip.
  return [{ x: 0, y: -1 }, ...body.filter((p) => p.y > -0.1 || Math.abs(p.x) > 0.55)];
}

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] =>
  unit([
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);

/** Contours with positive (clockwise on screen) area, so overlapping parts never cancel out. */
function clockwise(contour: Point[]): Point[] {
  let area = 0;
  contour.forEach((p, index) => {
    const q = contour[(index + 1) % contour.length] as Point;
    area += p.x * q.y - q.x * p.y;
  });
  return area < 0 ? [...contour].reverse() : contour;
}

const ellipse = (cx: number, cy: number, rx: number, ry: number): Point[] =>
  Array.from({ length: 32 }, (_, index) => {
    const t = (index / 32) * Math.PI * 2;
    return { x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry };
  });

const rays = (): Point[][] =>
  Array.from({ length: 8 }, (_, index) => {
    const a = (index / 8) * Math.PI * 2;
    const at = (radius: number, offset: number): Point => ({
      x: Math.cos(a) * radius - Math.sin(a) * offset,
      y: Math.sin(a) * radius + Math.cos(a) * offset,
    });
    return [at(0.6, -0.14), at(1, 0), at(0.6, 0.14)];
  });

const POLYGONS: Partial<Record<IconKind, Point[][]>> = Object.fromEntries(
  Object.entries({
    star: [star(5, 0.45)],
    heart: [heart()],
    triangle: [regular(3)],
    diamond: [
      unit([
        [0, -1],
        [0.72, 0],
        [0, 1],
        [-0.72, 0],
      ]),
    ],
    cross: [
      unit([
        [-0.3, -1],
        [0.3, -1],
        [0.3, -0.3],
        [1, -0.3],
        [1, 0.3],
        [0.3, 0.3],
        [0.3, 1],
        [-0.3, 1],
        [-0.3, 0.3],
        [-1, 0.3],
        [-1, -0.3],
        [-0.3, -0.3],
      ]),
    ],
    hexagon: [regular(6, 0)],
    arrow: [
      unit([
        [0, -1],
        [0.9, 0],
        [0.4, 0],
        [0.4, 1],
        [-0.4, 1],
        [-0.4, 0],
        [-0.9, 0],
      ]),
    ],
    drop: [drop()],
    bolt: [
      unit([
        [0.2, -1],
        [-0.55, 0.1],
        [-0.05, 0.1],
        [-0.25, 1],
        [0.6, -0.15],
        [0.05, -0.15],
      ]),
    ],
    house: [
      unit([
        [-0.9, -0.05],
        [0, -0.95],
        [0.9, -0.05],
        [0.65, -0.05],
        [0.65, 0.9],
        [-0.65, 0.9],
        [-0.65, -0.05],
      ]),
    ],
    tree: [
      unit([
        [0, -1],
        [0.55, -0.35],
        [-0.55, -0.35],
      ]),
      unit([
        [0, -0.65],
        [0.7, 0.15],
        [-0.7, 0.15],
      ]),
      unit([
        [0, -0.25],
        [0.85, 0.65],
        [-0.85, 0.65],
      ]),
      rect(-0.12, 0.6, 0.12, 1),
    ],
    fish: [
      ellipse(-0.15, 0, 0.8, 0.5),
      unit([
        [0.5, 0],
        [1, -0.55],
        [1, 0.55],
      ]),
    ],
    leaf: [
      Array.from({ length: 24 }, (_, index) => {
        const t = (index / 24) * Math.PI * 2;
        const side = Math.sin(t) >= 0 ? 0.62 : 0.3;
        return { x: Math.sin(t) * side, y: -Math.cos(t) * 0.9 };
      }),
      rect(-0.06, 0.8, 0.06, 1.2),
    ],
    flag: [
      rect(-0.75, -1, -0.58, 1),
      unit([
        [-0.58, -1],
        [0.85, -0.5],
        [-0.58, 0],
      ]),
    ],
    boat: [
      unit([
        [-0.95, 0.2],
        [0.95, 0.2],
        [0.6, 0.85],
        [-0.6, 0.85],
      ]),
      unit([
        [0.05, -1],
        [0.8, 0.12],
        [0.05, 0.12],
      ]),
      unit([
        [-0.05, -0.65],
        [-0.05, 0.12],
        [-0.75, 0.12],
      ]),
    ],
    cloud: [
      circlePoints(-0.45, 0.15, 0.4, 20),
      circlePoints(0.05, -0.2, 0.55, 24),
      circlePoints(0.55, 0.15, 0.4, 20),
      rect(-0.45, 0.15, 0.55, 0.55),
    ],
    bell: [
      unit([
        [0, -1],
        [0.35, -0.8],
        [0.5, -0.3],
        [0.55, 0.3],
        [0.95, 0.65],
        [-0.95, 0.65],
        [-0.55, 0.3],
        [-0.5, -0.3],
        [-0.35, -0.8],
      ]),
      circlePoints(0, 0.8, 0.2, 14),
    ],
    key: [
      circlePoints(0, -0.6, 0.4, 24),
      rect(-0.1, -0.3, 0.1, 1),
      rect(0.1, 0.5, 0.42, 0.66),
      rect(0.1, 0.78, 0.34, 0.94),
    ],
    mug: [
      rect(-0.75, -0.65, 0.45, 0.85),
      unit([
        [0.45, -0.35],
        [0.95, -0.35],
        [0.95, 0.45],
        [0.45, 0.45],
        [0.45, 0.2],
        [0.72, 0.2],
        [0.72, -0.1],
        [0.45, -0.1],
      ]),
    ],
    umbrella: [
      Array.from({ length: 21 }, (_, index) => {
        const t = Math.PI + (index / 20) * Math.PI;
        return { x: Math.cos(t) * 0.95, y: Math.sin(t) * 0.95 + 0.1 };
      }),
      rect(-0.05, 0.1, 0.05, 0.9),
      rect(-0.32, 0.8, 0.05, 0.92),
    ],
    sun: [circlePoints(0, 0, 0.5, 28), ...rays()],
    flower: [
      ...Array.from({ length: 5 }, (_, index) => {
        const a = -Math.PI / 2 + (index / 5) * Math.PI * 2;
        return circlePoints(Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0.42, 16);
      }),
      circlePoints(0, 0, 0.3, 16),
    ],
    hourglass: [
      unit([
        [-0.7, -1],
        [0.7, -1],
        [0.05, 0],
        [0.7, 1],
        [-0.7, 1],
        [-0.05, 0],
      ]),
    ],
    pentagon: [regular(5)],
    octagon: [regular(8, Math.PI / 8)],
    chevron: [
      unit([
        [-0.9, -0.7],
        [-0.4, -0.7],
        [0.9, 0],
        [-0.4, 0.7],
        [-0.9, 0.7],
        [0.4, 0],
      ]),
    ],
    crown: [
      unit([
        [-0.9, 0.65],
        [-0.95, -0.45],
        [-0.42, 0.05],
        [0, -0.75],
        [0.42, 0.05],
        [0.95, -0.45],
        [0.9, 0.65],
      ]),
      rect(-0.9, 0.65, 0.9, 0.88),
    ],
    rocket: [
      unit([
        [0, -1],
        [0.42, -0.35],
        [0.42, 0.52],
        [0.82, 0.85],
        [0.35, 0.75],
        [0.18, 1],
        [-0.18, 1],
        [-0.35, 0.75],
        [-0.82, 0.85],
        [-0.42, 0.52],
        [-0.42, -0.35],
      ]),
    ],
    plane: [
      unit([
        [0, -1],
        [0.18, -0.65],
        [0.18, -0.15],
        [1, 0.2],
        [1, 0.42],
        [0.18, 0.25],
        [0.16, 0.7],
        [0.48, 0.88],
        [0.48, 1],
        [0, 0.88],
        [-0.48, 1],
        [-0.48, 0.88],
        [-0.16, 0.7],
        [-0.18, 0.25],
        [-1, 0.42],
        [-1, 0.2],
        [-0.18, -0.15],
        [-0.18, -0.65],
      ]),
    ],
    anchor: [
      circlePoints(0, -0.76, 0.22, 16),
      rect(-0.1, -0.6, 0.1, 0.88),
      rect(-0.52, -0.36, 0.52, -0.18),
      unit([
        [-0.82, 0.22],
        [-0.58, 0.22],
        [-0.45, 0.58],
        [0, 0.72],
        [0.45, 0.58],
        [0.58, 0.22],
        [0.82, 0.22],
        [0.64, 0.78],
        [0, 0.98],
        [-0.64, 0.78],
      ]),
    ],
    camera: [
      rect(-0.92, -0.42, 0.92, 0.74),
      unit([
        [-0.44, -0.42],
        [-0.28, -0.78],
        [0.28, -0.78],
        [0.44, -0.42],
      ]),
    ],
    shield: [
      unit([
        [0, -0.96],
        [0.84, -0.62],
        [0.78, 0.12],
        [0.44, 0.66],
        [0, 0.98],
        [-0.44, 0.66],
        [-0.78, 0.12],
        [-0.84, -0.62],
      ]),
    ],
    trophy: [
      unit([
        [-0.64, -0.9],
        [0.64, -0.9],
        [0.52, -0.05],
        [0.18, 0.28],
        [-0.18, 0.28],
        [-0.52, -0.05],
      ]),
      rect(-0.14, 0.22, 0.14, 0.72),
      rect(-0.52, 0.68, 0.52, 0.94),
      unit([
        [-0.94, -0.72],
        [-0.56, -0.72],
        [-0.52, -0.18],
        [-0.86, -0.24],
      ]),
      unit([
        [0.56, -0.72],
        [0.94, -0.72],
        [0.86, -0.24],
        [0.52, -0.18],
      ]),
    ],
    musicNote: [
      circlePoints(-0.34, 0.62, 0.32, 18),
      rect(-0.12, -0.88, 0.12, 0.64),
      unit([
        [0.08, -0.88],
        [0.76, -0.58],
        [0.76, -0.22],
        [0.08, -0.52],
      ]),
    ],
    wrench: [
      unit([
        [-0.18, -0.2],
        [0.18, -0.2],
        [0.22, 0.94],
        [-0.22, 0.94],
      ]),
      unit([
        [-0.58, -0.92],
        [-0.24, -0.92],
        [-0.24, -0.48],
        [0.24, -0.48],
        [0.24, -0.92],
        [0.58, -0.92],
        [0.66, -0.34],
        [0.28, -0.06],
        [-0.28, -0.06],
        [-0.66, -0.34],
      ]),
    ],
    butterfly: [
      rect(-0.1, -0.68, 0.1, 0.74),
      unit([
        [-0.08, -0.14],
        [-0.94, -0.82],
        [-0.96, -0.06],
        [-0.24, 0.14],
      ]),
      unit([
        [0.08, -0.14],
        [0.94, -0.82],
        [0.96, -0.06],
        [0.24, 0.14],
      ]),
      unit([
        [-0.08, 0.08],
        [-0.78, 0.2],
        [-0.62, 0.86],
        [-0.08, 0.5],
      ]),
      unit([
        [0.08, 0.08],
        [0.78, 0.2],
        [0.62, 0.86],
        [0.08, 0.5],
      ]),
    ],
    lamp: [
      unit([
        [-0.56, -0.88],
        [0.56, -0.88],
        [0.86, 0.02],
        [-0.86, 0.02],
      ]),
      rect(-0.12, -0.02, 0.12, 0.72),
      rect(-0.5, 0.68, 0.5, 0.94),
    ],
    magnet: [
      unit([
        [-0.78, -0.88],
        [-0.34, -0.88],
        [-0.34, 0.24],
        [0, 0.48],
        [0.34, 0.24],
        [0.34, -0.88],
        [0.78, -0.88],
        [0.78, 0.34],
        [0.44, 0.84],
        [0, 0.96],
        [-0.44, 0.84],
        [-0.78, 0.34],
      ]),
    ],
  }).map(([kind, contours]) => [kind, contours.map(clockwise)]),
);

/** Anti-aliased mask of one icon of "radius" `radius` centred at (cx, cy), rotated by `angle`. */
export function iconMask(
  kind: IconKind,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  frame: Frame,
  mirror = false,
): Mask {
  if (kind === 'ring') {
    const outer = fillPolygons([circlePoints(cx, cy, radius)], frame);
    const hole = fillPolygons([circlePoints(cx, cy, radius * 0.5)], frame);
    return outer.subtract(hole);
  }
  if (kind === 'moon') {
    const outer = fillPolygons([circlePoints(cx, cy, radius)], frame);
    const dx = (mirror ? -1 : 1) * Math.cos(angle) * radius * 0.55;
    const dy = Math.sin(angle) * radius * 0.55;
    const bite = fillPolygons([circlePoints(cx + dx, cy + dy, radius * 0.82)], frame);
    return outer.subtract(bite);
  }
  const contours = POLYGONS[kind] as Point[][];
  // Mirroring flips x before turning: the glyph's own left-right axis, whatever the angle.
  return fillPolygons(
    contours.map((contour) =>
      place(mirror ? contour.map((p) => ({ x: -p.x, y: p.y })) : contour, cx, cy, angle, radius),
    ),
    frame,
  );
}

export const PIECE_KINDS = ['jigsaw', 'polygon', 'star', 'blob'] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];

/**
 * Mask of a slider piece / gap with its centre at (cx, cy) and a body of about `size` pixels.
 * `jigsaw` has random tabs and notches on its sides; the others are regular polygons, stars and
 * smooth blobs. Used for the true gap, the decoy gaps and the piece itself.
 */
export function pieceMask(
  kind: PieceKind,
  cx: number,
  cy: number,
  size: number,
  frame: Frame,
  rng: Rng,
): Mask {
  const half = size / 2;
  if (kind === 'jigsaw') {
    const corner = size * 0.18;
    // Rounded square: corners are quarter circles.
    const rounded: Point[] = [];
    const centres: [number, number, number][] = [
      [cx + half - corner, cy - half + corner, -Math.PI / 2],
      [cx + half - corner, cy + half - corner, 0],
      [cx - half + corner, cy + half - corner, Math.PI / 2],
      [cx - half + corner, cy - half + corner, Math.PI],
    ];
    for (const [ox, oy, start] of centres) {
      for (let step = 0; step <= 5; step += 1) {
        const a = start + (step / 5) * (Math.PI / 2);
        rounded.push({ x: ox + Math.cos(a) * corner, y: oy + Math.sin(a) * corner });
      }
    }
    let mask = fillPolygons([rounded], frame);
    const tab = size * rng.between(0.17, 0.22);
    const sides: [number, number][] = [
      [1, 0],
      [0, -1],
      [-1, 0],
      [0, 1],
    ];
    let outward = 0;
    for (const [dx, dy] of rng.shuffle(sides).slice(0, rng.int(2, 3))) {
      const bump = fillPolygons(
        [circlePoints(cx + dx * (half + tab * 0.2), cy + dy * (half + tab * 0.2), tab)],
        frame,
      );
      if (outward === 0 || rng.chance(0.6)) {
        mask = mask.union(bump);
        outward += 1;
      } else {
        const notch = fillPolygons(
          [circlePoints(cx + dx * (half - tab * 0.2), cy + dy * (half - tab * 0.2), tab)],
          frame,
        );
        mask = mask.subtract(notch);
      }
    }
    return mask;
  }
  if (kind === 'polygon') {
    const sides = rng.int(5, 8);
    return fillPolygons(
      [place(regular(sides), cx, cy, rng.between(0, Math.PI), half * 1.08)],
      frame,
    );
  }
  if (kind === 'star') {
    return fillPolygons(
      [
        place(
          star(rng.int(5, 7), rng.between(0.5, 0.62)),
          cx,
          cy,
          rng.between(-0.3, 0.3),
          half * 1.15,
        ),
      ],
      frame,
    );
  }
  const phase1 = rng.between(0, Math.PI * 2);
  const phase2 = rng.between(0, Math.PI * 2);
  const wobble1 = rng.between(0.1, 0.18);
  const wobble2 = rng.between(0.05, 0.1);
  const blob = Array.from({ length: 48 }, (_, index) => {
    const t = (index / 48) * Math.PI * 2;
    const r = half * (1 + wobble1 * Math.sin(3 * t + phase1) + wobble2 * Math.sin(5 * t + phase2));
    return { x: cx + Math.cos(t) * r, y: cy + Math.sin(t) * r };
  });
  return fillPolygons([blob], frame);
}
