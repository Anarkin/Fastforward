const bitFields = 3;
const channelMasks = [0x00ff0000, 0x0000ff00, 0x000000ff, 0xff000000];
const sRgb = 0x73524742;

function hasAlpha(
  rgba: Uint8Array | Uint8ClampedArray,
  bytes: number,
): boolean {
  for (let at = 3; at < bytes; at += 4) {
    if (rgba[at] !== 255) {
      return true;
    }
  }
  return false;
}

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
  const seenThrough = hasAlpha(rgba, pixelBytes);
  const infoBytes = seenThrough ? 108 : 40;
  const headerBytes = 14 + infoBytes;
  const out = new Uint8Array(headerBytes + pixelBytes);
  const view = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  view.setUint32(2, headerBytes + pixelBytes, true);
  view.setUint32(10, headerBytes, true);
  view.setUint32(14, infoBytes, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);
  view.setUint32(34, pixelBytes, true);
  if (seenThrough) {
    view.setUint32(30, bitFields, true);
    for (const [index, mask] of channelMasks.entries()) {
      view.setUint32(54 + index * 4, mask, true);
    }
    view.setUint32(70, sRgb, true);
  }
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
