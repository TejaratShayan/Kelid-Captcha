import type { Rng } from './rng.js';

export type Rgb = readonly [number, number, number];

export interface Point {
  readonly x: number;
  readonly y: number;
}

const SUBROWS = 4;

const clamp255 = (value: number): number => (value < 0 ? 0 : value > 255 ? 255 : value);

/** HSL (h in degrees, s and l in 0..1) to RGB. */
export function hsl(h: number, s: number, l: number): Rgb {
  const hue = (((h % 360) + 360) % 360) / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (offset: number): number => {
    let t = hue + offset;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    const value =
      t < 1 / 6
        ? p + (q - p) * 6 * t
        : t < 1 / 2
          ? q
          : t < 2 / 3
            ? p + (q - p) * (2 / 3 - t) * 6
            : p;
    return Math.round(value * 255);
  };
  return [channel(1 / 3), channel(0), channel(-1 / 3)];
}

export function mix(a: Rgb, b: Rgb, amount: number): Rgb {
  return [
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ];
}

/** A coverage mask (0..1 per pixel) over a rectangular frame whose origin is `x0, y0`. */
export class Mask {
  constructor(
    readonly x0: number,
    readonly y0: number,
    readonly width: number,
    readonly height: number,
    readonly data: Float32Array = new Float32Array(width * height),
  ) {}

  /** Coverage at an absolute coordinate (0 outside the frame). */
  at(x: number, y: number): number {
    const lx = x - this.x0;
    const ly = y - this.y0;
    return lx < 0 || ly < 0 || lx >= this.width || ly >= this.height
      ? 0
      : (this.data[ly * this.width + lx] ?? 0);
  }

  /** Per-pixel combination of two masks of the SAME frame. */
  combine(other: Mask, fn: (a: number, b: number) => number): Mask {
    const out = new Mask(this.x0, this.y0, this.width, this.height);
    for (let index = 0; index < out.data.length; index += 1) {
      out.data[index] = fn(this.data[index] ?? 0, other.data[index] ?? 0);
    }
    return out;
  }

  union(other: Mask): Mask {
    return this.combine(other, Math.max);
  }

  subtract(other: Mask): Mask {
    return this.combine(other, (a, b) => a * (1 - b));
  }

  /** The mask moved by whole pixels inside the same frame. */
  shifted(dx: number, dy: number): Mask {
    const out = new Mask(this.x0, this.y0, this.width, this.height);
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        const sx = x - dx;
        const sy = y - dy;
        if (sx >= 0 && sy >= 0 && sx < this.width && sy < this.height) {
          out.data[y * this.width + x] = this.data[sy * this.width + sx] ?? 0;
        }
      }
    }
    return out;
  }

  /**
   * The mask rotated by `angle` (radians), scaled by `scale` and optionally mirrored, around the
   * centre of its own frame (same frame size). Bilinear resampling followed by `crisp`, so the
   * edge softness of a transformed mask matches an untouched one.
   */
  transformed(angle: number, scale: number, mirror = false): Mask {
    const out = new Mask(this.x0, this.y0, this.width, this.height);
    const cx = this.width / 2;
    const cy = this.height / 2;
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const at = (x: number, y: number): number =>
      x < 0 || y < 0 || x >= this.width || y >= this.height
        ? 0
        : (this.data[y * this.width + x] ?? 0);
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        const vx = (x + 0.5 - cx) / scale;
        const vy = (y + 0.5 - cy) / scale;
        let sx = vx * cos - vy * sin;
        const sy = vx * sin + vy * cos;
        if (mirror) sx = -sx;
        const px = sx + cx - 0.5;
        const py = sy + cy - 0.5;
        const x0 = Math.floor(px);
        const y0 = Math.floor(py);
        const fx = px - x0;
        const fy = py - y0;
        out.data[y * this.width + x] =
          at(x0, y0) * (1 - fx) * (1 - fy) +
          at(x0 + 1, y0) * fx * (1 - fy) +
          at(x0, y0 + 1) * (1 - fx) * fy +
          at(x0 + 1, y0 + 1) * fx * fy;
      }
    }
    return out.crisp();
  }

  /** Sharpens the anti-aliased edge (about 1 pixel wide) so every shape has the same edge. */
  crisp(): Mask {
    const out = new Mask(this.x0, this.y0, this.width, this.height);
    for (let index = 0; index < out.data.length; index += 1) {
      const value = ((this.data[index] ?? 0) - 0.5) * 1.5 + 0.5;
      out.data[index] = value < 0 ? 0 : value > 1 ? 1 : value;
    }
    return out;
  }

  /** Intersection over union with another mask of the same frame size (1 = identical). */
  overlap(other: Mask): number {
    let both = 0;
    let either = 0;
    for (let index = 0; index < this.data.length; index += 1) {
      const a = this.data[index] ?? 0;
      const b = other.data[index] ?? 0;
      both += Math.min(a, b);
      either += Math.max(a, b);
    }
    return either === 0 ? 0 : both / either;
  }

  /** Separable box blur (radius in pixels); used for soft edges and shadows. */
  blurred(radius: number): Mask {
    if (radius < 1) return this;
    const { width, height } = this;
    const tmp = new Float32Array(width * height);
    const out = new Mask(this.x0, this.y0, width, height);
    const span = radius * 2 + 1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        for (let k = -radius; k <= radius; k += 1) {
          const sx = x + k;
          if (sx >= 0 && sx < width) sum += this.data[y * width + sx] ?? 0;
        }
        tmp[y * width + x] = sum / span;
      }
    }
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        for (let k = -radius; k <= radius; k += 1) {
          const sy = y + k;
          if (sy >= 0 && sy < height) sum += tmp[sy * width + x] ?? 0;
        }
        out.data[y * width + x] = sum / span;
      }
    }
    return out;
  }

  /** Smallest box containing every pixel above `threshold`, or undefined when empty. */
  bounds(threshold = 0.02): { x: number; y: number; width: number; height: number } | undefined {
    let minX = this.width;
    let minY = this.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        if ((this.data[y * this.width + x] ?? 0) > threshold) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    return maxX < 0
      ? undefined
      : {
          x: this.x0 + minX,
          y: this.y0 + minY,
          width: maxX - minX + 1,
          height: maxY - minY + 1,
        };
  }
}

/**
 * Anti-aliased polygon fill (exact horizontal coverage, 4 sub-rows vertically) with the
 * non-zero winding rule, so overlapping glyph contours and self-intersecting stars fill as
 * expected. The frame is `x0, y0, width, height` in absolute coordinates.
 */
export function fillPolygons(
  contours: readonly (readonly Point[])[],
  frame: { x0: number; y0: number; width: number; height: number },
): Mask {
  const mask = new Mask(frame.x0, frame.y0, frame.width, frame.height);
  const coverage = new Float32Array(frame.width);
  const crossings: { x: number; dir: number }[] = [];
  for (let row = 0; row < frame.height; row += 1) {
    coverage.fill(0);
    for (let sub = 0; sub < SUBROWS; sub += 1) {
      const y = frame.y0 + row + (sub + 0.5) / SUBROWS;
      crossings.length = 0;
      for (const contour of contours) {
        for (let index = 0; index < contour.length; index += 1) {
          const p = contour[index] as Point;
          const q = contour[(index + 1) % contour.length] as Point;
          if ((p.y <= y && q.y > y) || (q.y <= y && p.y > y)) {
            crossings.push({
              x: p.x + ((y - p.y) * (q.x - p.x)) / (q.y - p.y),
              dir: q.y > p.y ? 1 : -1,
            });
          }
        }
      }
      crossings.sort((a, b) => a.x - b.x);
      let winding = 0;
      for (let index = 0; index < crossings.length - 1; index += 1) {
        winding += (crossings[index] as { dir: number }).dir;
        if (winding === 0) continue;
        const from = (crossings[index] as { x: number }).x - frame.x0;
        const to = (crossings[index + 1] as { x: number }).x - frame.x0;
        const first = Math.max(0, Math.floor(from));
        const last = Math.min(frame.width - 1, Math.floor(to));
        for (let px = first; px <= last; px += 1) {
          const overlap = Math.min(to, px + 1) - Math.max(from, px);
          if (overlap > 0) coverage[px] = (coverage[px] ?? 0) + overlap / SUBROWS;
        }
      }
    }
    for (let px = 0; px < frame.width; px += 1) {
      mask.data[row * frame.width + px] = Math.min(1, coverage[px] ?? 0);
    }
  }
  return mask;
}

/** Smooth value noise in [0, 1] (bilinear lattice with smoothstep), one value per pixel. */
export function smoothNoise(rng: Rng, width: number, height: number, cell: number): Float32Array {
  const gw = Math.ceil(width / cell) + 2;
  const gh = Math.ceil(height / cell) + 2;
  const lattice = new Float32Array(gw * gh);
  for (let index = 0; index < lattice.length; index += 1) lattice[index] = rng.float();
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const fy = y / cell;
    const gy = Math.floor(fy);
    const ty = fy - gy;
    const sy = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < width; x += 1) {
      const fx = x / cell;
      const gx = Math.floor(fx);
      const tx = fx - gx;
      const sx = tx * tx * (3 - 2 * tx);
      const a = lattice[gy * gw + gx] as number;
      const b = lattice[gy * gw + gx + 1] as number;
      const c = lattice[(gy + 1) * gw + gx] as number;
      const d = lattice[(gy + 1) * gw + gx + 1] as number;
      out[y * width + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    }
  }
  return out;
}

/** An RGBA raster (straight alpha). All drawing helpers clip to the bounds. */
export class Raster {
  readonly data: Uint8ClampedArray;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  fill(color: Rgb, alpha = 255): this {
    for (let index = 0; index < this.data.length; index += 4) {
      this.data[index] = color[0];
      this.data[index + 1] = color[1];
      this.data[index + 2] = color[2];
      this.data[index + 3] = alpha;
    }
    return this;
  }

  /** Opaque linear gradient; `angle` in radians (0 = left to right). */
  linearGradient(from: Rgb, to: Rgb, angle: number): this {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const length = Math.abs(this.width * dx) + Math.abs(this.height * dy) || 1;
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        const t = ((x - this.width / 2) * dx + (y - this.height / 2) * dy) / length + 0.5;
        const index = (y * this.width + x) * 4;
        this.data[index] = from[0] + (to[0] - from[0]) * t;
        this.data[index + 1] = from[1] + (to[1] - from[1]) * t;
        this.data[index + 2] = from[2] + (to[2] - from[2]) * t;
        this.data[index + 3] = 255;
      }
    }
    return this;
  }

  /** Adds smooth luminance clouds of the given amplitude (levels) and feature size (px). */
  addClouds(rng: Rng, amplitude: number, cell: number): this {
    const field = smoothNoise(rng, this.width, this.height, cell);
    for (let index = 0; index < field.length; index += 1) {
      const delta = ((field[index] as number) - 0.5) * 2 * amplitude;
      const at = index * 4;
      this.data[at] = clamp255((this.data[at] as number) + delta);
      this.data[at + 1] = clamp255((this.data[at + 1] as number) + delta);
      this.data[at + 2] = clamp255((this.data[at + 2] as number) + delta);
    }
    return this;
  }

  /** Per-pixel grain (levels of amplitude), drawn from `noise` (see `Rng.pixelNoise`). */
  addGrain(noise: () => number, amplitude: number): this {
    for (let index = 0; index < this.data.length; index += 4) {
      const delta = (noise() - 0.5) * 2 * amplitude;
      this.data[index] = clamp255((this.data[index] as number) + delta);
      this.data[index + 1] = clamp255((this.data[index + 1] as number) + delta);
      this.data[index + 2] = clamp255((this.data[index + 2] as number) + delta);
    }
    return this;
  }

  /** Blends `color` through `mask` placed at its own frame origin. */
  paint(mask: Mask, color: Rgb | ((x: number, y: number) => Rgb), opacity = 1): this {
    for (let ly = 0; ly < mask.height; ly += 1) {
      const y = mask.y0 + ly;
      if (y < 0 || y >= this.height) continue;
      for (let lx = 0; lx < mask.width; lx += 1) {
        const x = mask.x0 + lx;
        if (x < 0 || x >= this.width) continue;
        const alpha = (mask.data[ly * mask.width + lx] ?? 0) * opacity;
        if (alpha <= 0.003) continue;
        const rgb = typeof color === 'function' ? color(x, y) : color;
        const index = (y * this.width + x) * 4;
        // Straight-alpha "over": exact for opaque targets, also right for a transparent layer.
        const below = (this.data[index + 3] as number) / 255;
        const out = alpha + below * (1 - alpha);
        for (let k = 0; k < 3; k += 1) {
          this.data[index + k] =
            (rgb[k] as number) * (alpha / out) +
            (this.data[index + k] as number) * ((below * (1 - alpha)) / out);
        }
        this.data[index + 3] = out * 255;
      }
    }
    return this;
  }

  /** Multiplies the colour under `mask` by `factor` (shadows, gaps). */
  shade(mask: Mask, factor: number): this {
    for (let ly = 0; ly < mask.height; ly += 1) {
      const y = mask.y0 + ly;
      if (y < 0 || y >= this.height) continue;
      for (let lx = 0; lx < mask.width; lx += 1) {
        const x = mask.x0 + lx;
        if (x < 0 || x >= this.width) continue;
        const alpha = mask.data[ly * mask.width + lx] ?? 0;
        if (alpha <= 0.003) continue;
        const scale = 1 + (factor - 1) * alpha;
        const index = (y * this.width + x) * 4;
        this.data[index] = clamp255((this.data[index] as number) * scale);
        this.data[index + 1] = clamp255((this.data[index + 1] as number) * scale);
        this.data[index + 2] = clamp255((this.data[index + 2] as number) * scale);
      }
    }
    return this;
  }

  /** Colour at integer coordinates (clamped to the bounds). */
  pixel(x: number, y: number): Rgb {
    const cx = Math.min(this.width - 1, Math.max(0, x));
    const cy = Math.min(this.height - 1, Math.max(0, y));
    const index = (cy * this.width + cx) * 4;
    return [
      this.data[index] as number,
      this.data[index + 1] as number,
      this.data[index + 2] as number,
    ];
  }

  /** Bilinear sample at fractional coordinates. */
  sample(x: number, y: number): Rgb {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = x - x0;
    const ty = y - y0;
    const a = this.pixel(x0, y0);
    const b = this.pixel(x0 + 1, y0);
    const c = this.pixel(x0, y0 + 1);
    const d = this.pixel(x0 + 1, y0 + 1);
    return [0, 1, 2].map(
      (k) =>
        (a[k] as number) * (1 - tx) * (1 - ty) +
        (b[k] as number) * tx * (1 - ty) +
        (c[k] as number) * (1 - tx) * ty +
        (d[k] as number) * tx * ty,
    ) as unknown as Rgb;
  }

  /** The pixels of a rectangle as a new raster (alpha kept as is). */
  crop(x: number, y: number, width: number, height: number): Raster {
    const out = new Raster(width, height);
    for (let row = 0; row < height; row += 1) {
      for (let col = 0; col < width; col += 1) {
        const sx = x + col;
        const sy = y + row;
        if (sx < 0 || sy < 0 || sx >= this.width || sy >= this.height) continue;
        const from = (sy * this.width + sx) * 4;
        const to = (row * width + col) * 4;
        out.data[to] = this.data[from] as number;
        out.data[to + 1] = this.data[from + 1] as number;
        out.data[to + 2] = this.data[from + 2] as number;
        out.data[to + 3] = this.data[from + 3] as number;
      }
    }
    return out;
  }
}

/** Circle polygon (used for tabs, discs, rings). */
export function circlePoints(cx: number, cy: number, radius: number, segments = 28): Point[] {
  return Array.from({ length: segments }, (_, index) => {
    const angle = (index / segments) * Math.PI * 2;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}

/** Rotates and scales a polygon around the origin, then moves it to (cx, cy). */
export function place(
  points: readonly Point[],
  cx: number,
  cy: number,
  angle: number,
  scale: number,
): Point[] {
  const cos = Math.cos(angle) * scale;
  const sin = Math.sin(angle) * scale;
  return points.map((p) => ({ x: cx + p.x * cos - p.y * sin, y: cy + p.x * sin + p.y * cos }));
}
