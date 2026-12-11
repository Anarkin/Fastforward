export function encodeBmp(
  width: number,
  height: number,
  rgba: Uint8Array | Uint8ClampedArray,
): Uint8Array {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    rgba.byteLength < width * height * 4
  ) {
    throw new Error('Invalid bitmap dimensions');
  }
  const rowBytes = width * 4;
  const pixelBytes = rowBytes * height;
  const headerBytes = 54;
  const out = new Uint8Array(headerBytes + pixelBytes);
  const view = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  view.setUint32(2, headerBytes + pixelBytes, true);
  view.setUint32(10, headerBytes, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelBytes, true);
  let dest = headerBytes;
  for (let row = height - 1; row >= 0; row -= 1) {
    const rowStart = row * rowBytes;
    for (let col = 0; col < rowBytes; col += 4) {
      const src = rowStart + col;
      out[dest] = rgba[src + 2];
      out[dest + 1] = rgba[src + 1];
      out[dest + 2] = rgba[src];
      out[dest + 3] = rgba[src + 3];
      dest += 4;
    }
  }
  return out;
}
