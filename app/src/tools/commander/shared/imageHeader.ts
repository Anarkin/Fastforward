const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const jpegFrames = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const startOfScan = 0xda;
const endOfImage = 0xd9;

export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

function text(bytes: Uint8Array, from: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(from, from + length));
}

function sized(width: number, height: number): PixelSize | undefined {
  return width > 0 && height > 0 ? { width, height } : undefined;
}

function isPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    pngSignature.every((value, index) => bytes[index] === value)
  );
}

function isGif(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 10 &&
    (text(bytes, 0, 6) === 'GIF87a' || text(bytes, 0, 6) === 'GIF89a')
  );
}

function isWebp(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 16 &&
    text(bytes, 0, 4) === 'RIFF' &&
    text(bytes, 8, 4) === 'WEBP'
  );
}

function pngSize(bytes: Uint8Array, view: DataView): PixelSize | undefined {
  return bytes.length >= 24 && text(bytes, 12, 4) === 'IHDR'
    ? sized(view.getUint32(16), view.getUint32(20))
    : undefined;
}

function storedJpegSize(
  bytes: Uint8Array,
  view: DataView,
): PixelSize | undefined {
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) {
      return undefined;
    }
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2;
      continue;
    }
    if (marker === startOfScan || marker === endOfImage) {
      return undefined;
    }
    const length = view.getUint16(at + 2);
    if (length < 2) {
      return undefined;
    }
    if (jpegFrames.has(marker)) {
      return length >= 7 && at + 9 <= bytes.length
        ? sized(view.getUint16(at + 7), view.getUint16(at + 5))
        : undefined;
    }
    at += 2 + length;
  }
  return undefined;
}

function webpSize(bytes: Uint8Array, view: DataView): PixelSize | undefined {
  const chunk = text(bytes, 12, 4);
  if (chunk === 'VP8X' && bytes.length >= 30) {
    const side = (at: number) =>
      (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) + 1;
    return sized(side(24), side(27));
  }
  if (chunk === 'VP8L' && bytes.length >= 25 && bytes[20] === 0x2f) {
    const packed = view.getUint32(21, true);
    return sized((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1);
  }
  if (
    chunk === 'VP8 ' &&
    bytes.length >= 30 &&
    bytes[23] === 0x9d &&
    bytes[24] === 0x01 &&
    bytes[25] === 0x2a
  ) {
    return sized(
      view.getUint16(26, true) & 0x3fff,
      view.getUint16(28, true) & 0x3fff,
    );
  }
  return undefined;
}

export function storedSizeOf(bytes: Uint8Array): PixelSize | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (isPng(bytes)) {
    return pngSize(bytes, view);
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const stored = storedJpegSize(bytes, view);
    return stored && sized(stored.width, stored.height);
  }
  if (isGif(bytes)) {
    return sized(view.getUint16(6, true), view.getUint16(8, true));
  }
  if (isWebp(bytes)) {
    return webpSize(bytes, view);
  }
  if (text(bytes, 0, 2) === 'BM' && bytes.length >= 26) {
    const dibSize = view.getUint32(14, true);
    if (dibSize === 12) {
      return sized(view.getUint16(18, true), view.getUint16(20, true));
    }
    if (dibSize >= 40 || dibSize === 16) {
      const width = view.getInt32(18, true);
      const height = Math.abs(view.getInt32(22, true));
      return width > 0 ? sized(width, height) : undefined;
    }
    return undefined;
  }
  return undefined;
}

export function jpegSize(bytes: Uint8Array): PixelSize | undefined {
  return bytes[0] === 0xff && bytes[1] === 0xd8
    ? storedJpegSize(
        bytes,
        new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      )
    : undefined;
}

function skipGifSubBlocks(bytes: Uint8Array, start: number): number {
  let at = start;
  while (at < bytes.length) {
    const size = bytes[at];
    at += 1;
    if (size === 0) {
      return at;
    }
    at += size;
  }
  return bytes.length;
}

function isAnimatedGif(bytes: Uint8Array): boolean {
  if (bytes.length < 14) {
    return false;
  }
  const packed = bytes[10];
  let at = 13;
  if ((packed & 0x80) !== 0) {
    const tableSize = 3 * (1 << ((packed & 0x07) + 1));
    at += tableSize;
  }
  let frames = 0;
  while (at < bytes.length) {
    const block = bytes[at];
    if (block === 0x3b) {
      return false;
    }
    if (block === 0x21) {
      at = skipGifSubBlocks(bytes, at + 2);
      continue;
    }
    if (block === 0x2c) {
      frames += 1;
      if (frames > 1) {
        return true;
      }
      if (at + 10 >= bytes.length) {
        return false;
      }
      const localPacked = bytes[at + 9];
      at += 10;
      if ((localPacked & 0x80) !== 0) {
        at += 3 * (1 << ((localPacked & 0x07) + 1));
      }
      at = skipGifSubBlocks(bytes, at + 1);
      continue;
    }
    return false;
  }
  return false;
}

function isAnimatedWebp(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 12;
  while (at + 8 <= bytes.length) {
    const chunk = text(bytes, at, 4);
    const size = view.getUint32(at + 4, true);
    if (
      chunk === 'VP8X' &&
      at + 9 <= bytes.length &&
      (bytes[at + 8] & 0x02) !== 0
    ) {
      return true;
    }
    if (chunk === 'ANIM') {
      return true;
    }
    const step = 8 + size + (size & 1);
    if (step < 8 || at + step <= at) {
      return false;
    }
    at += step;
  }
  return false;
}

function isAnimatedPng(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    const chunk = text(bytes, at + 4, 4);
    if (chunk === 'acTL') {
      return (
        length >= 8 && at + 12 <= bytes.length && view.getUint32(at + 8) > 1
      );
    }
    if (chunk === 'IDAT' || chunk === 'IEND') {
      return false;
    }
    at += 12 + length;
  }
  return false;
}

function isAnimatedAvif(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || text(bytes, 4, 4) !== 'ftyp') {
    return false;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxSize = view.getUint32(0);
  const end =
    boxSize === 0
      ? bytes.length
      : Math.min(bytes.length, boxSize >= 16 ? boxSize : 16);
  if (text(bytes, 8, 4) === 'avis') {
    return true;
  }
  for (let at = 16; at + 4 <= end; at += 4) {
    if (text(bytes, at, 4) === 'avis') {
      return true;
    }
  }
  return false;
}

export function isAnimatedImage(bytes: Uint8Array): boolean {
  if (isGif(bytes)) {
    return isAnimatedGif(bytes);
  }
  if (isWebp(bytes)) {
    return isAnimatedWebp(bytes);
  }
  if (isPng(bytes)) {
    return isAnimatedPng(bytes);
  }
  if (isAnimatedAvif(bytes)) {
    return true;
  }
  return false;
}
