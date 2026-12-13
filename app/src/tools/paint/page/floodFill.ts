import { tryParsedColor } from '../../../lib/shared/cssColor';
import type { Box, Point, Size } from '../../../lib/shared/geometry';

export interface Flood {
  readonly filled: Uint8Array;
  readonly size: Size;
  readonly bounds: Box;
}

function pixelOf(color: string): number | undefined {
  const parsed = tryParsedColor(color);
  if (parsed === undefined) {
    return undefined;
  }
  const [red, green, blue] = parsed;
  return new Uint32Array(Uint8Array.of(red, green, blue, 255).buffer)[0];
}

export function floodFill(
  { width, height, data }: Size & { readonly data: Uint8ClampedArray },
  { x, y }: Point,
  color: string,
): Flood | undefined {
  if (x < 0 || y < 0 || x >= width || y >= height) {
    return undefined;
  }
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
  const replaced = pixels[y * width + x];
  if (replaced === pixelOf(color)) {
    return undefined;
  }
  const filled = new Uint8Array(width * height);
  const open = (at: number) => pixels[at] === replaced && filled[at] === 0;
  const pending = [y * width + x];
  let left = x;
  let right = x;
  let top = y;
  let bottom = y;
  for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
    if (!open(at)) {
      continue;
    }
    const row = Math.floor(at / width);
    const rowStart = row * width;
    const rowEnd = rowStart + width;
    let from = at;
    while (from > rowStart && open(from - 1)) {
      from -= 1;
    }
    let to = at + 1;
    while (to < rowEnd && open(to)) {
      to += 1;
    }
    filled.fill(1, from, to);
    left = Math.min(left, from - rowStart);
    right = Math.max(right, to - 1 - rowStart);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
    for (const beside of [-width, width]) {
      const start = from + beside;
      const end = to + beside;
      if (start < 0 || start >= pixels.length) {
        continue;
      }
      for (let next = start; next < end; next += 1) {
        if (open(next) && (next === start || !open(next - 1))) {
          pending.push(next);
        }
      }
    }
  }
  return {
    filled,
    size: { width, height },
    bounds: {
      left,
      top,
      width: right - left + 1,
      height: bottom - top + 1,
    },
  };
}
