import { inflateSync } from 'node:zlib';

export interface ScreenshotPixels {
  readonly width: number;
  readonly height: number;
  readonly bgra: Buffer;
}

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const channelsOfColorType = new Map([
  [2, 3],
  [6, 4],
]);

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const fromLeft = Math.abs(estimate - left);
  const fromUp = Math.abs(estimate - up);
  const fromUpLeft = Math.abs(estimate - upLeft);
  if (fromLeft <= fromUp && fromLeft <= fromUpLeft) {
    return left;
  }
  return fromUp <= fromUpLeft ? up : upLeft;
}

function unfiltered(
  data: Buffer,
  width: number,
  height: number,
  channels: number,
): Buffer {
  const stride = width * channels;
  const rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)];
    const from = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const raw = data[from + x] ?? 0;
      const left = x >= channels ? (rows[row + x - channels] ?? 0) : 0;
      const up = y > 0 ? (rows[row - stride + x] ?? 0) : 0;
      const upLeft =
        y > 0 && x >= channels ? (rows[row - stride + x - channels] ?? 0) : 0;
      const predicted =
        filter === 0
          ? 0
          : filter === 1
            ? left
            : filter === 2
              ? up
              : filter === 3
                ? Math.floor((left + up) / 2)
                : filter === 4
                  ? paeth(left, up, upLeft)
                  : Number.NaN;
      if (Number.isNaN(predicted)) {
        throw new Error(`A row of the screenshot has filter ${String(filter)}`);
      }
      rows[row + x] = (raw + predicted) & 0xff;
    }
  }
  return rows;
}

export function screenshotPixels(png: Buffer): ScreenshotPixels {
  if (!png.subarray(0, signature.length).equals(signature)) {
    throw new Error('The screenshot is no PNG');
  }
  let width = 0;
  let height = 0;
  let channels = 0;
  const compressed: Buffer[] = [];
  for (let at = signature.length; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      const colorType = body[9] ?? 0;
      const interlaced = body[12];
      channels = channelsOfColorType.get(colorType) ?? 0;
      if (depth !== 8 || channels === 0 || interlaced !== 0) {
        throw new Error(
          `The screenshot has ${String(depth)} bits of color type ${String(colorType)}, interlaced ${String(interlaced)}`,
        );
      }
    } else if (type === 'IDAT') {
      compressed.push(body);
    }
    at += 12 + length;
  }
  const rows = unfiltered(
    inflateSync(Buffer.concat(compressed)),
    width,
    height,
    channels,
  );
  const bgra = Buffer.alloc(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel++) {
    const from = pixel * channels;
    bgra[pixel * 4] = rows[from + 2] ?? 0;
    bgra[pixel * 4 + 1] = rows[from + 1] ?? 0;
    bgra[pixel * 4 + 2] = rows[from] ?? 0;
    bgra[pixel * 4 + 3] = channels === 4 ? (rows[from + 3] ?? 0) : 0xff;
  }
  return { width, height, bgra };
}
