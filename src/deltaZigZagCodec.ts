/**
 * Pure zero-import G25-free axis-transposed ZigZag-delta Int16 byte-plane vector decoder (`H19-B-05`).
 * Shared by `src/ohgeDecode.ts` and `src/vectorCodec.ts` so `.ohge` decoding carries zero G25 imports.
 */

/**
 * Decode an axis-transposed ZigZag-delta byte-plane Int16 vector buffer (exact 0-ULP inverse)
 * for arbitrary dimension `dims` (1..64) and fixed-point `scale` (e.g. 40,000 or 10,000).
 */
export function decodeDeltaZigZagVectors(
  bytes: Uint8Array,
  byteOffset: number,
  count: number,
  dims: number,
  scale: number,
): number[][] {
  if (!Number.isInteger(dims) || dims < 1 || dims > 64) {
    throw new RangeError(`Invalid vector dimensions: ${dims}`);
  }
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError(`Invalid vector fixed-point scale: ${scale}`);
  }
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`Invalid compressed shard vector count: ${count}`);
  }
  const needed = count * dims * 2;
  if (!Number.isInteger(byteOffset) || byteOffset < 0 || byteOffset + needed > bytes.length) {
    throw new RangeError(
      `Compressed shard vector buffer truncated (offset=${byteOffset}, need=${needed}, len=${bytes.length})`,
    );
  }
  if (count === 0) return [];

  const vecs: number[][] = new Array(count);
  for (let i = 0; i < count; i++) {
    vecs[i] = new Array<number>(dims);
  }

  const planeBytes = count * dims;
  const hiBase = byteOffset;
  const loBase = byteOffset + planeBytes;
  let pos = 0;

  for (let k = 0; k < dims; k++) {
    let prev = 0;
    for (let i = 0; i < count; i++) {
      const zz = (bytes[hiBase + pos] << 8) | bytes[loBase + pos];
      pos++;
      const diff = (zz >>> 1) ^ -(zz & 1);
      let q = (prev + diff) & 0xffff;
      if (q >= 0x8000) q -= 0x10000;
      prev = q;
      const v = q / scale;
      vecs[i][k] = v === 0 ? 0 : v;
    }
  }
  return vecs;
}
