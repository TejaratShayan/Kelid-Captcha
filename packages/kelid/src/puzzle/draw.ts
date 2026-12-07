import { circlePoints, fillPolygons, mix, type Point, type Raster, type Rgb } from './raster.js';

/** Fills polygons into `raster` through a tight, clipped frame (cheap for small shapes). */
export function drawPolygons(
  raster: Raster,
  contours: readonly (readonly Point[])[],
  color: Rgb | ((x: number, y: number) => Rgb),
  opacity = 1,
): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const contour of contours) {
    for (const p of contour) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  const x0 = Math.max(0, Math.floor(minX) - 1);
  const y0 = Math.max(0, Math.floor(minY) - 1);
  const x1 = Math.min(raster.width, Math.ceil(maxX) + 1);
  const y1 = Math.min(raster.height, Math.ceil(maxY) + 1);
  if (x1 <= x0 || y1 <= y0) return;
  raster.paint(fillPolygons(contours, { x0, y0, width: x1 - x0, height: y1 - y0 }), color, opacity);
}

/**
 * A straight anti-aliased line of `width` pixels, walked along its major axis (much cheaper than
 * filling a thin rotated rectangle through a frame as large as the picture).
 */
export function drawLine(
  raster: Raster,
  from: Point,
  to: Point,
  width: number,
  color: Rgb,
  opacity: number,
): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const major = horizontal ? dx : dy;
  if (Math.abs(major) < 1) return;
  const slope = (horizontal ? dy : dx) / major;
  // Distance across the line is the minor-axis distance times cos(angle).
  const scale = 1 / Math.sqrt(1 + slope * slope);
  const half = width / 2 + 0.5;
  const steps = Math.abs(Math.round(major));
  const stepSign = Math.sign(major);
  for (let step = 0; step <= steps; step += 1) {
    const major0 = (horizontal ? from.x : from.y) + step * stepSign;
    const centre = (horizontal ? from.y : from.x) + step * stepSign * slope;
    const reach = Math.ceil(half / scale);
    for (let offset = -reach; offset <= reach; offset += 1) {
      const minor = Math.round(centre) + offset;
      const coverage = Math.min(1, half - Math.abs(minor - centre) * scale) * opacity;
      if (coverage <= 0) continue;
      const x = Math.round(horizontal ? major0 : minor);
      const y = Math.round(horizontal ? minor : major0);
      if (x < 0 || y < 0 || x >= raster.width || y >= raster.height) continue;
      const at = (y * raster.width + x) * 4;
      raster.data[at] = (raster.data[at] as number) * (1 - coverage) + color[0] * coverage;
      raster.data[at + 1] = (raster.data[at + 1] as number) * (1 - coverage) + color[1] * coverage;
      raster.data[at + 2] = (raster.data[at + 2] as number) * (1 - coverage) + color[2] * coverage;
    }
  }
}

export const WHITE: Rgb = [255, 255, 255];
export const BLACK: Rgb = [0, 0, 0];

export const lighter = (color: Rgb, amount: number): Rgb => mix(color, WHITE, amount);
export const darker = (color: Rgb, amount: number): Rgb => mix(color, BLACK, amount);

/** Fills rows `y0`..`y1` with a colour that depends on the progress 0..1 down the band. */
export function fillRows(
  raster: Raster,
  y0: number,
  y1: number,
  colorAt: (t: number) => Rgb,
): void {
  const from = Math.max(0, Math.floor(y0));
  const to = Math.min(raster.height, Math.ceil(y1));
  for (let y = from; y < to; y += 1) {
    const color = colorAt((y - y0) / Math.max(1, y1 - y0));
    for (let x = 0; x < raster.width; x += 1) {
      const at = (y * raster.width + x) * 4;
      raster.data[at] = color[0];
      raster.data[at + 1] = color[1];
      raster.data[at + 2] = color[2];
      raster.data[at + 3] = 255;
    }
  }
}

/** Axis-aligned rectangle (cheap: no anti-aliasing, used for windows and stripes). */
export function rect(
  raster: Raster,
  x: number,
  y: number,
  width: number,
  height: number,
  color: Rgb,
  opacity = 1,
): void {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(raster.width, Math.round(x + width));
  const y1 = Math.min(raster.height, Math.round(y + height));
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      const at = (py * raster.width + px) * 4;
      raster.data[at] = (raster.data[at] as number) * (1 - opacity) + color[0] * opacity;
      raster.data[at + 1] = (raster.data[at + 1] as number) * (1 - opacity) + color[1] * opacity;
      raster.data[at + 2] = (raster.data[at + 2] as number) * (1 - opacity) + color[2] * opacity;
      raster.data[at + 3] = 255;
    }
  }
}

export const disc = (
  raster: Raster,
  x: number,
  y: number,
  radius: number,
  color: Rgb,
  opacity = 1,
) => drawPolygons(raster, [circlePoints(x, y, radius, radius > 20 ? 40 : 20)], color, opacity);
