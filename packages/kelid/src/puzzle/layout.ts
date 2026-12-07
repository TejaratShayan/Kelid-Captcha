import type { Rng } from './rng.js';

export interface Spot {
  readonly x: number;
  readonly y: number;
}

/**
 * Random centres inside `area` at least `gap` apart. The gap shrinks slightly after many failed
 * attempts so a crowded picture still lays out; throws only when there really is no room.
 */
export function scatter(
  rng: Rng,
  count: number,
  area: { left: number; top: number; right: number; bottom: number },
  gap: number,
): Spot[] {
  for (let relax = 0; relax < 4; relax += 1) {
    const minimum = gap * (1 - relax * 0.06);
    const spots: Spot[] = [];
    for (let attempt = 0; attempt < 400 && spots.length < count; attempt += 1) {
      const candidate = {
        x: rng.between(area.left, area.right),
        y: rng.between(area.top, area.bottom),
      };
      if (
        spots.every((other) => Math.hypot(other.x - candidate.x, other.y - candidate.y) >= minimum)
      ) {
        spots.push(candidate);
      }
    }
    if (spots.length === count) return spots;
  }
  throw new Error('no room for the shapes');
}
