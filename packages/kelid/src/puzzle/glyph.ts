import { type Raster, type Rgb, hsl } from './raster.js';
import { type IconKind, iconMask } from './shapes.js';
import type { Rng } from './rng.js';
import { DEFAULT_STYLE, type StyleProfile } from './style.js';

export interface Icon {
  readonly kind: IconKind;
  readonly color: Rgb;
}

/** A readable icon colour: saturated, mid lightness, never too close to white. */
export function iconColor(rng: Rng, hue: number): Rgb {
  const { style } = rng;
  return hsl(
    hue + rng.between(-style.glyphHueJitter, style.glyphHueJitter),
    rng.range(style.glyphSaturation),
    rng.range(style.glyphLightness),
  );
}

/** Draws one glyph with a soft shadow and a white outline, optionally mirrored left-right. */
export function drawIcon(
  raster: Raster,
  icon: Icon,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  mirror = false,
  style: StyleProfile = DEFAULT_STYLE,
): void {
  const frame = {
    x0: Math.floor(cx - radius - 4),
    y0: Math.floor(cy - radius - 4),
    width: Math.ceil(radius * 2 + 8),
    height: Math.ceil(radius * 2 + 8),
  };
  const mask = iconMask(icon.kind, cx, cy, radius, angle, frame, mirror);
  // Soft shadow, a white outline (the mask blurred and thresholded), then the colour.
  const { glyphOutline, glyphShadow } = style;
  raster.paint(
    mask.blurred(2).shifted(glyphShadow.dx, glyphShadow.dy),
    [0, 0, 0],
    glyphShadow.opacity,
  );
  const outline = mask
    .blurred(glyphOutline)
    .combine(mask, (blur, base) => Math.min(1, blur * 3) * (1 - base));
  raster.paint(
    mask.combine(outline, (a, b) => Math.max(a, b)),
    [255, 255, 255],
    0.95,
  );
  raster.paint(mask, icon.color);
}
