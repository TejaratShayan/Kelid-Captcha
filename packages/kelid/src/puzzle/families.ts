import { WHITE, darker, disc, drawLine, drawPolygons, fillRows, lighter, rect } from './draw.js';
import { circlePoints, fillPolygons, mix, type Point, type Raster, type Rgb } from './raster.js';
import type { Rng } from './rng.js';

/** Paints one picture style over the whole raster, using the given harmonious palette. */
export type Painter = (raster: Raster, rng: Rng, palette: readonly Rgb[]) => void;

/** A closed wobbly outline: a circle whose radius is modulated by two random harmonics. */
function wobble(rng: Rng, cx: number, cy: number, radius: number, points = 44): Point[] {
  const a = rng.between(0.12, 0.28);
  const b = rng.between(0.05, 0.14);
  const pa = rng.between(0, Math.PI * 2);
  const pb = rng.between(0, Math.PI * 2);
  const ka = rng.int(2, 4);
  const kb = rng.int(4, 7);
  return Array.from({ length: points }, (_, index) => {
    const t = (index / points) * Math.PI * 2;
    const r = radius * (1 + a * Math.sin(ka * t + pa) + b * Math.sin(kb * t + pb));
    return { x: cx + Math.cos(t) * r, y: cy + Math.sin(t) * r };
  });
}

/** A ridge: a sine-sum polyline closed down to the bottom edge. */
function ridge(
  raster: Raster,
  rng: Rng,
  base: number,
  amplitude: number,
  color: Rgb,
  jag = 0,
): void {
  const f1 = rng.between(0.01, 0.025);
  const f2 = rng.between(0.03, 0.06);
  const p1 = rng.between(0, Math.PI * 2);
  const p2 = rng.between(0, Math.PI * 2);
  const points: Point[] = [];
  for (let x = 0; x <= raster.width + 6; x += 6) {
    points.push({
      x,
      y:
        base +
        amplitude * Math.sin(x * f1 + p1) +
        amplitude * 0.35 * Math.sin(x * f2 + p2) +
        (jag > 0 ? rng.between(-jag, jag) : 0),
    });
  }
  points.push({ x: raster.width + 6, y: raster.height }, { x: 0, y: raster.height });
  drawPolygons(raster, [points], color);
}

function cloud(raster: Raster, rng: Rng, x: number, y: number, size: number, opacity: number) {
  for (let puff = 0; puff < rng.int(4, 6); puff += 1) {
    disc(
      raster,
      x + rng.between(-1, 1) * size,
      y + rng.between(-0.25, 0.25) * size,
      size * rng.between(0.35, 0.6),
      WHITE,
      opacity,
    );
  }
}

/** Large soft discs over a gradient. */
const blobs: Painter = (raster, rng, palette) => {
  raster.linearGradient(rng.pick(palette), rng.pick(palette), rng.between(0, Math.PI * 2));
  const count = rng.int(10, 16);
  for (let index = 0; index < count; index += 1) {
    const radius = rng.between(raster.height * 0.12, raster.height * 0.5);
    disc(
      raster,
      rng.between(0, raster.width),
      rng.between(0, raster.height),
      radius,
      rng.pick(palette),
      rng.between(0.25, 0.7),
    );
  }
};

/** Voronoi mosaic: every pixel takes the colour of its nearest seed, shaded by distance. */
const mosaic: Painter = (raster, rng, palette) => {
  const seeds = Array.from({ length: rng.int(22, 36) }, () => ({
    x: rng.between(0, raster.width),
    y: rng.between(0, raster.height),
    color: rng.pick(palette),
  }));
  // The nearest seed is searched per 2x2 block (the grain and dithering hide the coarser edges).
  const stride = 2;
  for (let y = 0; y < raster.height; y += stride) {
    for (let x = 0; x < raster.width; x += stride) {
      let best = 0;
      let bestDistance = Infinity;
      for (let index = 0; index < seeds.length; index += 1) {
        const seed = seeds[index] as { x: number; y: number };
        const distance = (seed.x - x) ** 2 + (seed.y - y) ** 2;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
      const color = (seeds[best] as { color: Rgb }).color;
      const shade = 1 - Math.min(0.28, Math.sqrt(bestDistance) / 260);
      for (let dy = 0; dy < stride && y + dy < raster.height; dy += 1) {
        for (let dx = 0; dx < stride && x + dx < raster.width; dx += 1) {
          const at = ((y + dy) * raster.width + x + dx) * 4;
          raster.data[at] = color[0] * shade;
          raster.data[at + 1] = color[1] * shade;
          raster.data[at + 2] = color[2] * shade;
          raster.data[at + 3] = 255;
        }
      }
    }
  }
};

/** Sinusoidal colour bands. */
const waves: Painter = (raster, rng, palette) => {
  raster.linearGradient(rng.pick(palette), rng.pick(palette), Math.PI / 2);
  const bands = rng.int(5, 8);
  for (let band = 0; band < bands; band += 1) {
    const base = (band / bands) * raster.height + rng.between(-10, 10);
    const amplitude = rng.between(6, 22);
    const frequency = rng.between(0.015, 0.05);
    const phase = rng.between(0, Math.PI * 2);
    const points: Point[] = [];
    for (let x = 0; x <= raster.width; x += 8) {
      points.push({ x, y: base + amplitude * Math.sin(x * frequency + phase) });
    }
    points.push({ x: raster.width, y: raster.height }, { x: 0, y: raster.height });
    drawPolygons(raster, [points], rng.pick(palette), rng.between(0.4, 0.8));
  }
};

/** Sky, sun or moon with a glow, clouds, layered hills and a few pines. */
const landscape: Painter = (raster, rng, palette) => {
  const { width, height } = raster;
  const night = rng.chance(0.3);
  const [p0, p1, p2, p3] = palette as [Rgb, Rgb, Rgb, Rgb];
  const top = night ? darker(p0, 0.75) : lighter(p0, 0.2);
  const bottom = night ? darker(p1, 0.35) : lighter(p1, 0.55);
  fillRows(raster, 0, height * 0.75, (t) => mix(top, bottom, t));
  fillRows(raster, height * 0.75, height, () => darker(p2, 0.3));
  const sunX = rng.between(width * 0.15, width * 0.85);
  const sunY = rng.between(height * 0.15, height * 0.4);
  const sun: Rgb = night ? [236, 236, 220] : [255, 236, 170];
  disc(raster, sunX, sunY, rng.between(40, 56), sun, 0.14);
  disc(raster, sunX, sunY, rng.between(26, 34), sun, 0.28);
  disc(raster, sunX, sunY, rng.between(12, 19), sun, 0.95);
  if (night) {
    const noise = rng.pixelNoise();
    for (let star = 0; star < 50; star += 1) {
      disc(raster, noise() * width, noise() * height * 0.55, 0.5 + noise(), [255, 255, 235], 0.9);
    }
  } else {
    for (let index = 0; index < rng.int(2, 4); index += 1) {
      cloud(
        raster,
        rng,
        rng.between(20, width - 20),
        rng.between(10, height * 0.35),
        rng.between(14, 26),
        0.55,
      );
    }
  }
  const layers = rng.int(3, 4);
  const colors = [p2, p3, p1, p0];
  for (let layer = 0; layer < layers; layer += 1) {
    const base = height * (0.5 + (layer / layers) * 0.38);
    const color = darker(
      mix(colors[layer] as Rgb, bottom, (layers - layer - 1) * 0.18),
      layer * 0.1,
    );
    ridge(raster, rng, base, rng.between(8, 20), color, 0);
  }
  // Pines on the front hill.
  for (let index = 0; index < rng.int(6, 11); index += 1) {
    const x = rng.between(6, width - 6);
    const base = rng.between(height * 0.82, height - 4);
    const size = rng.between(10, 20);
    const tree = darker(p3, rng.between(0.45, 0.65));
    for (let tier = 0; tier < 3; tier += 1) {
      const y = base - tier * size * 0.35;
      drawPolygons(
        raster,
        [
          [
            { x: x - size * (0.5 - tier * 0.12), y },
            { x: x + size * (0.5 - tier * 0.12), y },
            { x, y: y - size * 0.7 },
          ],
        ],
        tree,
      );
    }
  }
};

/** A city skyline at dusk or night: two rows of buildings, lit windows, antennas. */
const skyline: Painter = (raster, rng, palette) => {
  const { width, height } = raster;
  const [p0, p1, p2] = palette as [Rgb, Rgb, Rgb];
  const night = rng.chance(0.55);
  const top = night ? darker(p0, 0.7) : lighter(p0, 0.1);
  const bottom = night ? darker(p1, 0.2) : lighter(p1, 0.5);
  fillRows(raster, 0, height, (t) => mix(top, bottom, t));
  if (night) {
    const noise = rng.pixelNoise();
    for (let star = 0; star < 40; star += 1) {
      disc(raster, noise() * width, noise() * height * 0.4, 0.5 + noise() * 0.6, WHITE, 0.8);
    }
  }
  disc(
    raster,
    rng.between(40, width - 40),
    rng.between(20, height * 0.3),
    rng.between(12, 20),
    [250, 240, 200],
    0.9,
  );
  const rows: { color: Rgb; windows: boolean; low: number; high: number }[] = [
    { color: mix(bottom, p2, 0.35), windows: false, low: 0.32, high: 0.62 },
    { color: darker(p2, night ? 0.75 : 0.55), windows: true, low: 0.2, high: 0.52 },
  ];
  for (const row of rows) {
    let x = rng.between(-10, 4);
    while (x < width) {
      const w = rng.between(22, 46);
      const h = rng.between(row.low, row.high) * height;
      rect(raster, x, height - h, w, h + 2, row.color);
      if (rng.chance(0.35)) {
        drawPolygons(
          raster,
          [
            [
              { x: x + w * 0.45, y: height - h },
              { x: x + w * 0.55, y: height - h },
              { x: x + w * 0.5, y: height - h - rng.between(8, 18) },
            ],
          ],
          row.color,
        );
      }
      if (row.windows) {
        const lit: Rgb = night ? [255, 214, 120] : lighter(p0, 0.6);
        for (let wy = height - h + 6; wy < height - 6; wy += 9) {
          for (let wx = x + 4; wx < x + w - 6; wx += 8) {
            if (rng.chance(night ? 0.5 : 0.7)) rect(raster, wx, wy, 4, 5, lit, night ? 0.95 : 0.55);
          }
        }
      }
      x += w + rng.between(0, 4);
    }
  }
};

/** Abstract geometric mosaic: a grid of cells with halves, quarter discs, diamonds and dots. */
const geometric: Painter = (raster, rng, palette) => {
  const cell = rng.pick([30, 36, 40, 45]);
  const background = rng.pick(palette);
  raster.fill(background);
  for (let cy = 0; cy * cell < raster.height; cy += 1) {
    for (let cx = 0; cx * cell < raster.width; cx += 1) {
      const x = cx * cell;
      const y = cy * cell;
      const a = rng.pick(palette);
      const b = rng.pick(palette);
      const flip = rng.int(0, 3);
      const kind = rng.int(0, 5);
      const corner = [
        { x, y },
        { x: x + cell, y },
        { x: x + cell, y: y + cell },
        { x, y: y + cell },
      ];
      if (kind === 0) {
        drawPolygons(raster, [[corner[0], corner[1], corner[2]] as Point[]], a);
        drawPolygons(raster, [[corner[0], corner[2], corner[3]] as Point[]], b);
      } else if (kind === 1) {
        const mid = corner[flip] as Point;
        const arc: Point[] = [mid];
        for (let step = 0; step <= 10; step += 1) {
          const angle = (flip * Math.PI) / 2 + (step / 10) * (Math.PI / 2);
          arc.push({ x: mid.x + Math.cos(angle) * cell, y: mid.y + Math.sin(angle) * cell });
        }
        drawPolygons(raster, [arc], a);
      } else if (kind === 2) {
        drawPolygons(
          raster,
          [
            [
              { x: x + cell / 2, y },
              { x: x + cell, y: y + cell / 2 },
              { x: x + cell / 2, y: y + cell },
              { x, y: y + cell / 2 },
            ],
          ],
          a,
        );
      } else if (kind === 3) {
        disc(raster, x + cell / 2, y + cell / 2, cell * 0.38, a);
        disc(raster, x + cell / 2, y + cell / 2, cell * 0.18, b);
      } else if (kind === 4) {
        rect(raster, x, y, cell, cell / 2, a);
      }
    }
  }
};

/** Out-of-focus lights: translucent discs of many sizes over a dark gradient. */
const bokeh: Painter = (raster, rng, palette) => {
  const { width, height } = raster;
  raster.linearGradient(
    darker(rng.pick(palette), 0.62),
    darker(rng.pick(palette), 0.35),
    rng.between(0, Math.PI * 2),
  );
  for (let index = 0; index < rng.int(28, 42); index += 1) {
    const radius = rng.between(7, 34);
    const color = lighter(rng.pick(palette), rng.between(0.1, 0.5));
    const x = rng.between(0, width);
    const y = rng.between(0, height);
    disc(raster, x, y, radius, color, rng.between(0.14, 0.38));
    // A brighter rim: the same disc again, slightly smaller, then the core left dimmer.
    if (radius > 14) disc(raster, x, y, radius * 0.82, darker(color, 0.25), 0.16);
  }
};

/** Sky over the sea: horizon, sun glitter, wave lines and sometimes a sailboat. */
const water: Painter = (raster, rng, palette) => {
  const { width, height } = raster;
  const [p0, p1, p2] = palette as [Rgb, Rgb, Rgb];
  const horizon = height * rng.between(0.36, 0.5);
  fillRows(raster, 0, horizon, (t) => mix(lighter(p0, 0.25), lighter(p1, 0.65), t));
  fillRows(raster, horizon, height, (t) => mix(darker(p2, 0.1), darker(p2, 0.55), t));
  const sunX = rng.between(width * 0.2, width * 0.8);
  disc(raster, sunX, horizon - rng.between(6, 24), rng.between(14, 24), [255, 240, 190], 0.95);
  for (let line = 0; line < 18; line += 1) {
    const y = horizon + 4 + (line / 18) ** 1.5 * (height - horizon);
    const amp = 1 + (y - horizon) * 0.04;
    const freq = rng.between(0.04, 0.09);
    const phase = rng.between(0, 6.28);
    let previous: Point | undefined;
    for (let x = 0; x <= width; x += 6) {
      const point = { x, y: y + amp * Math.sin(x * freq + phase) };
      if (previous !== undefined)
        drawLine(raster, previous, point, 1.2, WHITE, rng.between(0.12, 0.3));
      previous = point;
    }
  }
  for (let spark = 0; spark < 24; spark += 1) {
    const y = horizon + rng.between(3, height - horizon);
    const x = sunX + rng.between(-1, 1) * (12 + (y - horizon) * 0.5);
    drawLine(raster, { x, y }, { x: x + rng.between(5, 14), y }, 1.4, [255, 244, 200], 0.6);
  }
  if (rng.chance(0.6)) {
    const x = rng.between(50, width - 50);
    const y = horizon + rng.between(8, 30);
    drawPolygons(
      raster,
      [
        [
          { x: x - 16, y },
          { x: x + 16, y },
          { x: x + 10, y: y + 7 },
          { x: x - 11, y: y + 7 },
        ],
      ],
      [60, 40, 34],
    );
    drawPolygons(
      raster,
      [
        [
          { x: x - 1, y: y - 1 },
          { x: x - 1, y: y - 26 },
          { x: x + 14, y: y - 1 },
        ],
      ],
      [245, 245, 240],
    );
    drawPolygons(
      raster,
      [
        [
          { x: x - 4, y: y - 3 },
          { x: x - 4, y: y - 20 },
          { x: x - 14, y: y - 3 },
        ],
      ],
      [230, 230, 224],
    );
  }
};

/** Deep space: nebula blobs, many stars of different brightness and a ringed planet. */
const starfield: Painter = (raster, rng, palette) => {
  const { width, height } = raster;
  raster.linearGradient(
    darker(rng.pick(palette), 0.85),
    darker(rng.pick(palette), 0.7),
    rng.between(0, 6.28),
  );
  for (let index = 0; index < rng.int(3, 6); index += 1) {
    drawPolygons(
      raster,
      [wobble(rng, rng.between(0, width), rng.between(0, height), rng.between(40, 90))],
      lighter(rng.pick(palette), 0.1),
      rng.between(0.1, 0.25),
    );
  }
  const noise = rng.pixelNoise();
  for (let star = 0; star < rng.int(110, 170); star += 1) {
    const x = noise() * width;
    const y = noise() * height;
    const level = 120 + noise() * 135;
    rect(raster, x, y, 1.4, 1.4, [level, level, Math.min(255, level + 20)], 0.9);
  }
  for (let star = 0; star < 9; star += 1) {
    const x = noise() * width;
    const y = noise() * height;
    const size = 2 + noise() * 3;
    drawLine(raster, { x: x - size, y }, { x: x + size, y }, 1, [255, 255, 235], 0.8);
    drawLine(raster, { x, y: y - size }, { x, y: y + size }, 1, [255, 255, 235], 0.8);
  }
  const px = rng.between(70, width - 70);
  const py = rng.between(50, height - 50);
  const radius = rng.between(24, 38);
  const body = lighter(rng.pick(palette), 0.1);
  const frame = {
    x0: Math.floor(px - radius - 2),
    y0: Math.floor(py - radius - 2),
    width: Math.ceil(radius * 2 + 4),
    height: Math.ceil(radius * 2 + 4),
  };
  const planet = fillPolygons([circlePoints(px, py, radius, 48)], frame);
  const lit = fillPolygons(
    [circlePoints(px - radius * 0.35, py - radius * 0.35, radius * 1.0, 48)],
    frame,
  );
  raster.paint(planet, body);
  raster.paint(planet.subtract(lit), darker(body, 0.6), 0.75);
  for (let band = 0; band < 3; band += 1) {
    const by = py + rng.between(-0.6, 0.6) * radius;
    raster.paint(
      planet.combine(
        fillPolygons(
          [
            [
              { x: px - radius, y: by - 2 },
              { x: px + radius, y: by - 2 },
              { x: px + radius, y: by + 2 },
              { x: px - radius, y: by + 2 },
            ],
          ],
          frame,
        ),
        Math.min,
      ),
      lighter(body, 0.35),
      0.35,
    );
  }
  const tilt = rng.between(-0.4, 0.4);
  const ring: Point[] = Array.from({ length: 48 }, (_, index) => {
    const a = (index / 48) * Math.PI * 2;
    const rx = Math.cos(a) * radius * 1.7;
    const ry = Math.sin(a) * radius * 0.35;
    return {
      x: px + rx * Math.cos(tilt) - ry * Math.sin(tilt),
      y: py + rx * Math.sin(tilt) + ry * Math.cos(tilt),
    };
  });
  for (let index = 0; index < ring.length; index += 1) {
    const p = ring[index] as Point;
    const q = ring[(index + 1) % ring.length] as Point;
    drawLine(raster, p, q, 2, lighter(body, 0.5), 0.8);
  }
};

/** Smooth gradient with layered organic blobs and light contour rings. */
const organic: Painter = (raster, rng, palette) => {
  const { width, height } = raster;
  raster.linearGradient(rng.pick(palette), rng.pick(palette), rng.between(0, Math.PI * 2));
  for (let index = 0; index < rng.int(6, 10); index += 1) {
    const cx = rng.between(0, width);
    const cy = rng.between(0, height);
    const radius = rng.between(height * 0.2, height * 0.55);
    const color = rng.pick(palette);
    const shape = wobble(rng, cx, cy, radius);
    drawPolygons(raster, [shape], color, rng.between(0.45, 0.85));
    for (const scale of [0.78, 0.56]) {
      drawPolygons(
        raster,
        [shape.map((p) => ({ x: cx + (p.x - cx) * scale, y: cy + (p.y - cy) * scale }))],
        lighter(color, 0.3 * (1 - scale) * 3),
        0.28,
      );
    }
  }
};

/** Woven or printed fabric: stripes, plaid, polka dots, zigzag or argyle. */
const textile: Painter = (raster, rng, palette) => {
  const { width, height } = raster;
  const base = rng.pick(palette);
  raster.fill(base);
  // Contrasting inks on the cloth, so the pattern reads even when the palette is narrow.
  const a = lighter(rng.pick(palette), 0.45);
  const b = darker(rng.pick(palette), 0.45);
  const c = rng.chance(0.5) ? WHITE : darker(base, 0.6);
  const variant = rng.int(0, 4);
  if (variant === 0) {
    const stripe = rng.int(10, 18);
    const slant = rng.between(0.4, 1.4);
    for (let x = -height * slant; x < width; x += stripe * 2) {
      drawPolygons(
        raster,
        [
          [
            { x, y: 0 },
            { x: x + stripe, y: 0 },
            { x: x + stripe + height * slant, y: height },
            { x: x + height * slant, y: height },
          ],
        ],
        a,
        0.85,
      );
    }
  } else if (variant === 1) {
    const step = rng.int(26, 40);
    for (let x = rng.int(0, step); x < width; x += step)
      rect(raster, x, 0, step * 0.35, height, a, 0.5);
    for (let y = rng.int(0, step); y < height; y += step)
      rect(raster, 0, y, width, step * 0.35, b, 0.5);
    for (let x = 0; x < width; x += step) rect(raster, x, 0, 2, height, c, 0.7);
    for (let y = 0; y < height; y += step) rect(raster, 0, y, width, 2, c, 0.7);
  } else if (variant === 2) {
    const step = rng.int(22, 32);
    for (let row = 0; row * step * 0.5 < height + step; row += 1) {
      for (let x = (row % 2) * (step / 2); x < width + step; x += step) {
        disc(raster, x, row * step * 0.5, step * 0.27, row % 4 < 2 ? a : b);
      }
    }
  } else if (variant === 3) {
    const amp = rng.int(10, 16);
    const period = rng.int(22, 34);
    for (let y = 0; y < height + amp; y += amp * 2) {
      const line: Point[] = [];
      for (let x = -period; x < width + period; x += period / 2) {
        line.push({ x, y: y + (Math.round((x + period) / (period / 2)) % 2 === 0 ? 0 : amp) });
      }
      for (let index = 0; index + 1 < line.length; index += 1) {
        drawLine(
          raster,
          line[index] as Point,
          line[index + 1] as Point,
          amp * 0.5,
          y % (amp * 4) === 0 ? a : b,
          0.9,
        );
      }
    }
  } else {
    const step = rng.int(30, 42);
    for (let row = -1; row * step * 0.5 < height + step; row += 1) {
      for (let x = (row % 2) * (step / 2); x < width + step; x += step) {
        const y = row * step * 0.5;
        drawPolygons(
          raster,
          [
            [
              { x, y: y - step * 0.5 },
              { x: x + step * 0.5, y },
              { x, y: y + step * 0.5 },
              { x: x - step * 0.5, y },
            ],
          ],
          row % 4 < 2 ? a : b,
          0.9,
        );
      }
    }
    for (let x = 0; x < width; x += step) rect(raster, x, 0, 1, height, c, 0.4);
  }
};

/** Layered alpine peaks with snow caps and a shimmering lake reflection below. */
const mountains: Painter = (raster, rng, palette) => {
  const { width, height } = raster;
  const [p0, p1, p2, p3] = palette as [Rgb, Rgb, Rgb, Rgb];
  const horizon = height * rng.between(0.58, 0.68);
  fillRows(raster, 0, horizon, (t) => mix(lighter(p0, 0.22), lighter(p1, 0.58), t));
  disc(
    raster,
    rng.between(width * 0.2, width * 0.8),
    rng.between(height * 0.14, horizon * 0.45),
    rng.between(14, 22),
    [255, 240, 185],
    0.92,
  );
  // Two layers of jagged snow-capped peaks.
  for (let layer = 0; layer < 2; layer += 1) {
    const peaks = rng.int(3, 5);
    const bodyColor = darker(layer === 0 ? p2 : p3, layer === 0 ? 0.22 : 0.45);
    const snowColor = mix(WHITE, lighter(p0, 0.7), 0.25);
    const baseY = horizon + layer * 10;
    for (let i = 0; i < peaks; i += 1) {
      const cx = ((i + 0.5) / peaks) * width + rng.between(-24, 24);
      const span = rng.between(54, 96);
      const peakH = rng.between(48, 86) * (layer === 0 ? 1 : 0.75);
      const tipY = Math.max(12, baseY - peakH);
      drawPolygons(
        raster,
        [
          [
            { x: cx - span, y: baseY },
            { x: cx, y: tipY },
            { x: cx + span, y: baseY },
          ],
        ],
        bodyColor,
      );
      // Snow cap on top third of the peak.
      const cap = 0.34;
      const capY = tipY + (baseY - tipY) * cap;
      drawPolygons(
        raster,
        [
          [
            { x: cx - span * cap, y: capY },
            { x: cx, y: tipY },
            { x: cx + span * cap, y: capY },
            { x: cx + span * cap * 0.35, y: capY - 4 },
            { x: cx - span * cap * 0.2, y: capY + 5 },
          ],
        ],
        snowColor,
        0.92,
      );
    }
  }
  // Alpine lake below the horizon with subtle horizontal shimmer.
  fillRows(raster, horizon, height, (t) => mix(darker(p1, 0.2), darker(p3, 0.55), t));
  for (let i = 0; i < 16; i += 1) {
    const y = horizon + 4 + rng.between(0, height - horizon - 6);
    const x = rng.between(0, width - 30);
    drawLine(
      raster,
      { x, y },
      { x: x + rng.between(18, 52), y },
      1.3,
      WHITE,
      rng.between(0.15, 0.35),
    );
  }
};

/** Vibrant stained-glass mosaic: diagonal & vertical leaded panes in jewel tones. */
const stainedGlass: Painter = (raster, rng, palette) => {
  const { width, height } = raster;
  const cols = rng.int(6, 9);
  const rows = rng.int(4, 6);
  const cw = width / cols;
  const ch = height / rows;
  const lead: Rgb = [28, 30, 38];
  const jitter = () => rng.between(-cw * 0.18, cw * 0.18);
  const grid: Point[][] = Array.from({ length: rows + 1 }, (_, r) =>
    Array.from({ length: cols + 1 }, (_, c) => ({
      x: c === 0 ? 0 : c === cols ? width : c * cw + jitter(),
      y: r === 0 ? 0 : r === rows ? height : r * ch + rng.between(-ch * 0.18, ch * 0.18),
    })),
  );
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const a = grid[r]![c]!;
      const b = grid[r]![c + 1]!;
      const d = grid[r + 1]![c + 1]!;
      const e = grid[r + 1]![c]!;
      if (rng.chance(0.55)) {
        drawPolygons(raster, [[a, b, d]], lighter(rng.pick(palette), rng.between(0, 0.2)));
        drawPolygons(raster, [[a, d, e]], darker(rng.pick(palette), rng.between(0, 0.25)));
        drawLine(raster, a, d, 2, lead, 0.78);
      } else {
        drawPolygons(raster, [[a, b, d, e]], rng.pick(palette));
      }
      drawLine(raster, a, b, 2, lead, 0.78);
      drawLine(raster, a, e, 2, lead, 0.78);
    }
  }
};

export const SCENE_FAMILIES = [
  'blobs',
  'mosaic',
  'waves',
  'landscape',
  'skyline',
  'geometric',
  'bokeh',
  'water',
  'starfield',
  'organic',
  'textile',
  'mountains',
  'stainedGlass',
] as const;
export type SceneFamily = (typeof SCENE_FAMILIES)[number];

/**
 * Families whose content continues across a tile edge (horizons, buildings, waterlines): used by
 * the swap puzzle, where a person must see that a tile does not belong.
 */
export const STRUCTURED_FAMILIES: readonly SceneFamily[] = [
  'landscape',
  'skyline',
  'water',
  'mountains',
];

export const PAINTERS: Record<SceneFamily, Painter> = {
  blobs,
  mosaic,
  waves,
  landscape,
  skyline,
  geometric,
  bokeh,
  water,
  starfield,
  organic,
  textile,
  mountains,
  stainedGlass,
};
