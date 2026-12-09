import { darker, disc, drawLine, drawPolygons, fillRows, lighter, rect, WHITE } from './draw.js';
import { hsl, mix, type Point, type Raster, type Rgb } from './raster.js';
import type { Rng } from './rng.js';

/**
 * Upright scenes for the rotate puzzle. Each one has clear orientation cues that a person reads
 * at once (sky above, ground below, things standing on the ground) without a "brighter on top"
 * shortcut: the palette is random and the sky is sometimes the darker half.
 */
export type UprightScene = (scene: Raster, rng: Rng) => void;

function skyColors(rng: Rng, hue: number): [Rgb, Rgb] {
  return rng.chance(0.3)
    ? [hsl(hue, 0.5, 0.16), hsl(hue + 30, 0.55, 0.42)]
    : [hsl(hue, 0.55, 0.62), hsl(hue + 20, 0.6, 0.88)];
}

/** Sea, sand, a lighthouse or a palm and a sailboat. */
export const seaside: UprightScene = (scene, rng) => {
  const { width, height } = scene;
  const hue = rng.between(180, 230);
  const [top, bottom] = skyColors(rng, hue);
  const horizon = height * rng.between(0.42, 0.52);
  fillRows(scene, 0, horizon, (t) => mix(top, bottom, t));
  const sea = hsl(hue + 5, 0.55, rng.between(0.28, 0.42));
  fillRows(scene, horizon, height, (t) => mix(sea, darker(sea, 0.45), t));
  disc(
    scene,
    rng.between(50, width - 50),
    horizon - rng.between(20, 70),
    rng.between(14, 24),
    [255, 238, 180],
    0.95,
  );
  for (let line = 0; line < 14; line += 1) {
    const y = horizon + 6 + (line / 14) ** 1.4 * (height * 0.4);
    const phase = rng.between(0, 6.28);
    let previous: Point | undefined;
    for (let x = 0; x <= width; x += 8) {
      const point = { x, y: y + 2 * Math.sin(x * 0.07 + phase) };
      if (previous !== undefined)
        drawLine(scene, previous, point, 1.3, WHITE, rng.between(0.12, 0.3));
      previous = point;
    }
  }
  // The beach: a wavy edge, sand below it.
  const edge = height * 0.8;
  const shore: Point[] = [];
  for (let x = 0; x <= width; x += 8)
    shore.push({ x, y: edge + 7 * Math.sin(x * 0.03 + rng.between(0, 1)) });
  shore.push({ x: width, y: height }, { x: 0, y: height });
  drawPolygons(scene, [shore], hsl(40, 0.55, rng.between(0.6, 0.75)));
  const x = rng.between(width * 0.2, width * 0.8);
  if (rng.chance(0.5)) {
    // Lighthouse: striped tapered tower, gallery, lamp, roof.
    const base = edge + 4;
    const tower = rng.between(100, 130);
    for (let stripe = 0; stripe < 4; stripe += 1) {
      const y1 = base - (stripe / 4) * tower;
      const y0 = base - ((stripe + 1) / 4) * tower;
      const half = (t: number): number => 14 - t * 5;
      drawPolygons(
        scene,
        [
          [
            { x: x - half(stripe / 4), y: y1 },
            { x: x + half(stripe / 4), y: y1 },
            { x: x + half((stripe + 1) / 4), y: y0 },
            { x: x - half((stripe + 1) / 4), y: y0 },
          ],
        ],
        stripe % 2 === 0 ? [236, 236, 232] : [200, 50, 46],
      );
    }
    rect(scene, x - 12, base - tower - 5, 24, 5, [50, 50, 56]);
    rect(scene, x - 7, base - tower - 16, 14, 11, [255, 224, 120]);
    drawPolygons(
      scene,
      [
        [
          { x: x - 11, y: base - tower - 16 },
          { x: x + 11, y: base - tower - 16 },
          { x, y: base - tower - 30 },
        ],
      ],
      [60, 50, 60],
    );
  } else {
    // Palm: a leaning trunk and fronds spreading up and out.
    const base = edge + 10;
    const lean = rng.between(-18, 18);
    const topX = x + lean;
    const topY = base - rng.between(90, 120);
    drawPolygons(
      scene,
      [
        [
          { x: x - 4, y: base },
          { x: x + 4, y: base },
          { x: topX + 2, y: topY },
          { x: topX - 2, y: topY },
        ],
      ],
      [110, 78, 48],
    );
    for (let frond = 0; frond < 6; frond += 1) {
      const angle = -Math.PI + (frond / 5) * Math.PI;
      const tipX = topX + Math.cos(angle) * 44;
      const tipY = topY + Math.sin(angle) * 22 + 14;
      drawPolygons(
        scene,
        [
          [
            { x: topX, y: topY },
            { x: (topX + tipX) / 2, y: (topY + tipY) / 2 - 12 },
            { x: tipX, y: tipY },
            { x: (topX + tipX) / 2, y: (topY + tipY) / 2 + 3 },
          ],
        ],
        [34, 120, 70],
      );
    }
  }
  // Sailboat on the water.
  const bx = rng.between(30, width - 40);
  const by = horizon + rng.between(14, 40);
  drawPolygons(
    scene,
    [
      [
        { x: bx - 16, y: by },
        { x: bx + 16, y: by },
        { x: bx + 10, y: by + 7 },
        { x: bx - 11, y: by + 7 },
      ],
    ],
    [70, 46, 40],
  );
  drawPolygons(
    scene,
    [
      [
        { x: bx, y: by - 1 },
        { x: bx, y: by - 26 },
        { x: bx + 15, y: by - 1 },
      ],
    ],
    [248, 248, 244],
  );
  scene.addClouds(rng, 12, 18);
};

/** Dunes, a big sun, cacti and far mesas. */
export const desert: UprightScene = (scene, rng) => {
  const { width, height } = scene;
  const hue = rng.between(15, 45);
  const [top, bottom] = skyColors(rng, hue + 160);
  const horizon = height * rng.between(0.5, 0.58);
  fillRows(scene, 0, height, (t) => mix(top, bottom, Math.min(1, t * 1.4)));
  disc(
    scene,
    rng.between(60, width - 60),
    rng.between(40, horizon - 30),
    rng.between(22, 34),
    [255, 232, 160],
    0.95,
  );
  // Mesas on the horizon.
  const mesa = mix(hsl(hue, 0.45, 0.5), bottom, 0.45);
  for (let index = 0; index < rng.int(2, 3); index += 1) {
    const x = rng.between(20, width - 80);
    const w = rng.between(50, 90);
    const h = rng.between(26, 48);
    drawPolygons(
      scene,
      [
        [
          { x, y: horizon + 2 },
          { x: x + 10, y: horizon - h },
          { x: x + w - 10, y: horizon - h },
          { x: x + w, y: horizon + 2 },
        ],
      ],
      mesa,
    );
  }
  for (let layer = 0; layer < 3; layer += 1) {
    const base = horizon + layer * (height - horizon) * 0.28;
    const phase = rng.between(0, 6.28);
    const points: Point[] = [];
    for (let x = 0; x <= width; x += 6) {
      points.push({
        x,
        y: base + 14 * Math.sin(x * 0.012 + phase) + 6 * Math.sin(x * 0.04 + phase * 2),
      });
    }
    points.push({ x: width, y: height }, { x: 0, y: height });
    drawPolygons(scene, [points], darker(hsl(hue, 0.6, rng.between(0.55, 0.7)), layer * 0.12));
  }
  for (let index = 0; index < rng.int(2, 4); index += 1) {
    const x = rng.between(30, width - 30);
    const base = rng.between(horizon + 40, height - 20);
    const size = rng.between(34, 60);
    const green = darker([60, 140, 82], rng.between(0, 0.25));
    rect(scene, x - 5, base - size, 10, size, green);
    drawPolygons(
      scene,
      [
        [
          { x: x - 5, y: base - size },
          { x: x + 5, y: base - size },
          { x: x, y: base - size - 6 },
        ],
      ],
      green,
    );
    for (const side of [-1, 1]) {
      const arm = rng.between(0.35, 0.6) * size;
      rect(scene, x + side * 5 - (side < 0 ? 12 : 0), base - arm, 12, 6, green);
      rect(scene, x + side * 15 - (side < 0 ? 6 : 0), base - arm - 16, 6, 22, green);
    }
  }
  scene.addClouds(rng, 12, 18);
};

/** A street of houses with windows and doors, a road and street lamps. */
export const town: UprightScene = (scene, rng) => {
  const { width, height } = scene;
  const [top, bottom] = skyColors(rng, rng.between(0, 360));
  const ground = height * 0.74;
  fillRows(scene, 0, ground, (t) => mix(top, bottom, t));
  disc(
    scene,
    rng.between(40, width - 40),
    rng.between(24, 80),
    rng.between(12, 20),
    [250, 240, 200],
    0.9,
  );
  fillRows(scene, ground, height, (t) => mix([74, 76, 84], [52, 54, 62], t));
  // Pavement and road markings.
  rect(scene, 0, ground, width, 10, [150, 150, 156]);
  for (let x = 6; x < width; x += 44) rect(scene, x, ground + 34, 24, 4, [236, 220, 120]);
  let x = rng.between(-12, 4);
  while (x < width) {
    const w = rng.between(40, 64);
    const h = rng.between(50, 100);
    const wall = hsl(rng.between(0, 60), rng.between(0.3, 0.6), rng.between(0.5, 0.78));
    rect(scene, x, ground - h, w, h, wall);
    const roof = hsl(rng.between(0, 25), 0.55, 0.32);
    if (rng.chance(0.6)) {
      drawPolygons(
        scene,
        [
          [
            { x: x - 4, y: ground - h },
            { x: x + w + 4, y: ground - h },
            { x: x + w / 2, y: ground - h - rng.between(16, 30) },
          ],
        ],
        roof,
      );
    } else {
      rect(scene, x - 3, ground - h - 6, w + 6, 6, roof);
    }
    for (let wy = ground - h + 10; wy < ground - 34; wy += 22) {
      for (let wx = x + 7; wx < x + w - 14; wx += 18) {
        rect(scene, wx, wy, 10, 13, lighter(hsl(205, 0.5, 0.6), rng.between(0, 0.3)));
        rect(scene, wx, wy + 13, 10, 2, darker(wall, 0.35));
      }
    }
    rect(scene, x + w / 2 - 5, ground - 26, 10, 26, hsl(rng.between(0, 40), 0.4, 0.25));
    x += w + rng.between(0, 6);
  }
  for (let index = 0; index < 2; index += 1) {
    const lx = rng.between(30, width - 30);
    rect(scene, lx - 1.5, ground - 56, 3, 60, [40, 40, 46]);
    disc(scene, lx, ground - 58, 5, [255, 240, 170], 0.95);
  }
  scene.addClouds(rng, 10, 18);
};

/** Snow-capped alpine peaks over a lake, a pine shore and birds in the sky. */
export const alpine: UprightScene = (scene, rng) => {
  const { width, height } = scene;
  const hue = rng.between(190, 235);
  const [top, bottom] = skyColors(rng, hue);
  const horizon = height * rng.between(0.56, 0.64);
  fillRows(scene, 0, horizon, (t) => mix(top, bottom, t));
  disc(
    scene,
    rng.between(50, width - 50),
    rng.between(32, horizon * 0.48),
    rng.between(14, 22),
    [255, 240, 180],
    0.95,
  );
  // Snow-capped peaks standing upright on the horizon.
  const peakColor = hsl(hue + 10, 0.28, 0.34);
  for (let i = 0; i < 3; i += 1) {
    const cx = width * (0.2 + i * 0.3) + rng.between(-18, 18);
    const span = rng.between(65, 92);
    const tipY = horizon - rng.between(68, 106);
    drawPolygons(
      scene,
      [
        [
          { x: cx - span, y: horizon + 2 },
          { x: cx, y: tipY },
          { x: cx + span, y: horizon + 2 },
        ],
      ],
      darker(peakColor, i * 0.08),
    );
    const capY = tipY + (horizon - tipY) * 0.36;
    drawPolygons(
      scene,
      [
        [
          { x: cx - span * 0.36, y: capY },
          { x: cx, y: tipY },
          { x: cx + span * 0.36, y: capY },
        ],
      ],
      [244, 248, 252],
    );
  }
  // Lake below the mountains.
  const waterColor = hsl(hue, 0.5, 0.34);
  fillRows(scene, horizon, height, (t) => mix(waterColor, darker(waterColor, 0.45), t));
  for (let i = 0; i < 12; i += 1) {
    const y = horizon + 6 + rng.between(0, height - horizon - 12);
    const x = rng.between(10, width - 50);
    drawLine(scene, { x, y }, { x: x + rng.between(20, 46), y }, 1.4, WHITE, 0.25);
  }
  // Foreground shore and upright pines.
  const shoreY = height * 0.82;
  rect(scene, 0, shoreY, width, height - shoreY, hsl(115, 0.4, 0.24));
  for (let i = 0; i < 4; i += 1) {
    const tx = rng.between(34, width - 34);
    const base = rng.between(shoreY + 8, height - 10);
    const h = rng.between(32, 48);
    rect(scene, tx - 2.5, base - h * 0.25, 5, h * 0.25, [76, 52, 34]);
    drawPolygons(
      scene,
      [
        [
          { x: tx - h * 0.32, y: base - h * 0.2 },
          { x: tx + h * 0.32, y: base - h * 0.2 },
          { x: tx, y: base - h },
        ],
      ],
      [28, 92, 54],
    );
  }
  scene.addClouds(rng, 10, 18);
};

export const UPRIGHT_SCENES: readonly UprightScene[] = [seaside, desert, town, alpine];
