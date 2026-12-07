import { deflateSync } from 'node:zlib';
import type { Raster } from './raster.js';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

function header(width: number, height: number, depth: number, colorType: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = depth;
  ihdr[9] = colorType;
  return chunk('IHDR', ihdr);
}

/**
 * Per-row PNG filtering. `adaptive` tries None/Sub/Up/Paeth and keeps the row with the smallest
 * sum of absolute values (best for truecolour); otherwise every row uses the single filter
 * `fixed` (palette indices do not benefit from arithmetic filters, and this is much faster).
 */
function filterRows(
  raw: ArrayLike<number>,
  rowBytes: number,
  bytesPerPixel: number,
  height: number,
  mode: { adaptive: true } | { adaptive: false; fixed: 0 | 1 | 2 | 4 },
): Buffer {
  const out = Buffer.alloc((rowBytes + 1) * height);
  const filters = mode.adaptive ? [0, 1, 2, 4] : [mode.fixed];
  const candidates = filters.map(() => Buffer.alloc(rowBytes));
  for (let row = 0; row < height; row += 1) {
    const base = row * rowBytes;
    const prevBase = base - rowBytes;
    const scores = filters.map(() => 0);
    for (let i = 0; i < rowBytes; i += 1) {
      const x = raw[base + i] as number;
      const a = i >= bytesPerPixel ? (raw[base + i - bytesPerPixel] as number) : 0;
      const b = row > 0 ? (raw[prevBase + i] as number) : 0;
      const c = row > 0 && i >= bytesPerPixel ? (raw[prevBase + i - bytesPerPixel] as number) : 0;
      for (let f = 0; f < filters.length; f += 1) {
        let predicted = 0;
        switch (filters[f]) {
          case 1:
            predicted = a;
            break;
          case 2:
            predicted = b;
            break;
          case 4: {
            const p = a + b - c;
            const pa = Math.abs(p - a);
            const pb = Math.abs(p - b);
            const pc = Math.abs(p - c);
            predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            break;
          }
        }
        const value = (x - predicted) & 0xff;
        (candidates[f] as Buffer)[i] = value;
        scores[f] = (scores[f] as number) + (value < 128 ? value : 256 - value);
      }
    }
    let best = 0;
    for (let f = 1; f < filters.length; f += 1) {
      if ((scores[f] as number) < (scores[best] as number)) best = f;
    }
    out[row * (rowBytes + 1)] = filters[best] as number;
    (candidates[best] as Buffer).copy(out, row * (rowBytes + 1) + 1);
  }
  return out;
}

/** Truecolour + alpha PNG (used for the small transparent puzzle piece). */
export function encodeRgbaPng(raster: Raster): Buffer {
  const rowBytes = raster.width * 4;
  const filtered = filterRows(raster.data, rowBytes, 4, raster.height, { adaptive: true });
  return Buffer.concat([
    SIGNATURE,
    header(raster.width, raster.height, 8, 6),
    chunk('IDAT', deflateSync(filtered, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Palette: a 6 x 7 x 6 colour cube (252 entries), mapped with ordered dithering.
const LEVELS_R = 6;
const LEVELS_G = 7;
const LEVELS_B = 6;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function palette(): Buffer {
  const out = Buffer.alloc(LEVELS_R * LEVELS_G * LEVELS_B * 3);
  let at = 0;
  for (let r = 0; r < LEVELS_R; r += 1) {
    for (let g = 0; g < LEVELS_G; g += 1) {
      for (let b = 0; b < LEVELS_B; b += 1) {
        out[at++] = Math.round((r * 255) / (LEVELS_R - 1));
        out[at++] = Math.round((g * 255) / (LEVELS_G - 1));
        out[at++] = Math.round((b * 255) / (LEVELS_B - 1));
      }
    }
  }
  return out;
}
const PALETTE = palette();

/**
 * Snaps the (opaque) raster to the palette colours in place, with 4x4 ordered dithering so smooth
 * gradients keep their look and the file stays small. Idempotent on already snapped pixels.
 */
export function snapToPalette(raster: Raster, dither = true, phase = 0): void {
  const { data, width, height } = raster;
  const snap = (value: number, levels: number, bias: number): number => {
    const step = 255 / (levels - 1);
    const index = Math.min(levels - 1, Math.max(0, Math.floor((value + bias * step) / step)));
    return Math.round(index * step);
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const bias = dither
        ? ((BAYER[((y & 3) * 4 + (x & 3) + phase) & 15] as number) + 0.5) / 16
        : 0.5;
      data[at] = snap(data[at] as number, LEVELS_R, bias);
      data[at + 1] = snap(data[at + 1] as number, LEVELS_G, bias);
      data[at + 2] = snap(data[at + 2] as number, LEVELS_B, bias);
    }
  }
}

/** Indexed-colour PNG of an opaque raster (palette cube; call `snapToPalette` first). */
export function encodeIndexedPng(raster: Raster): Buffer {
  const { data, width, height } = raster;
  const indices = new Uint8Array(width * height);
  const index = (value: number, levels: number): number => Math.round((value / 255) * (levels - 1));
  for (let i = 0; i < indices.length; i += 1) {
    indices[i] =
      index(data[i * 4] as number, LEVELS_R) * LEVELS_G * LEVELS_B +
      index(data[i * 4 + 1] as number, LEVELS_G) * LEVELS_B +
      index(data[i * 4 + 2] as number, LEVELS_B);
  }
  const filtered = filterRows(indices, width, 1, height, { adaptive: false, fixed: 0 });
  return Buffer.concat([
    SIGNATURE,
    header(width, height, 8, 3),
    chunk('PLTE', PALETTE),
    chunk('IDAT', deflateSync(filtered, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function toDataUrl(png: Buffer): string {
  return `data:image/png;base64,${png.toString('base64')}`;
}
