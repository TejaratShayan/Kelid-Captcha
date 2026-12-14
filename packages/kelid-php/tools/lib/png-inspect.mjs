// PNG structure helpers for the golden vectors: the zlib byte stream of Node and PHP may differ
// (different deflate implementations), so a picture is compared through its chunks and the
// INFLATED image data (filter bytes + scanlines), which fully determine the decoded pixels.
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** @returns {{chunks: string[], ihdr: string, plte: string|null, other: string|null, idat: string, idatBytes: number, width: number, height: number, colorType: number}} */
export function inspectPng(png) {
  const bytes = Buffer.from(png);
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('not a PNG');
  const chunks = [];
  const idat = [];
  const other = createHash('sha256');
  let hasOther = false;
  let ihdr = null;
  let plte = null;
  let offset = 8;
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.subarray(offset + 4, offset + 8).toString('latin1');
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    chunks.push(type);
    if (type === 'IDAT') idat.push(data);
    else if (type === 'IHDR') ihdr = data;
    else if (type === 'PLTE') plte = data;
    else if (type !== 'IEND') {
      other.update(type).update(data);
      hasOther = true;
    }
  }
  const raw = inflateSync(Buffer.concat(idat));
  return {
    chunks: chunks.filter((type, index) => type !== 'IDAT' || chunks[index - 1] !== 'IDAT'),
    ihdr: sha(ihdr),
    plte: plte === null ? null : sha(plte),
    other: hasOther ? other.digest('hex') : null,
    idat: sha(raw),
    idatBytes: raw.length,
    width: ihdr.readUInt32BE(0),
    height: ihdr.readUInt32BE(4),
    colorType: ihdr[9],
  };
}
