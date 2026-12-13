import type { Box, Point } from '../../../lib/shared/geometry';

export interface FilledArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly runs: Uint8Array;
}

export interface FilledRect extends Box {
  readonly level: number;
}

export const fullCoverage = 255;

const digit = 128;

export function encodeRuns(
  coverage: Uint8Array,
  stride: number,
  { left, top, width, height }: Box,
): Uint8Array {
  const out: number[] = [];
  let level = coverage[top * stride + left];
  let length = 0;
  const write = () => {
    while (length >= digit) {
      out.push((length % digit) + digit);
      length = Math.floor(length / digit);
    }
    out.push(length, level);
  };
  for (let row = top; row < top + height; row += 1) {
    const start = row * stride + left;
    for (let at = start; at < start + width; at += 1) {
      if (coverage[at] !== level) {
        write();
        level = coverage[at];
        length = 0;
      }
      length += 1;
    }
  }
  write();
  return Uint8Array.from(out);
}

interface Runs {
  readonly ends: Uint32Array;
  readonly levels: Uint8Array;
}

const decoded = new WeakMap<Uint8Array, Runs>();

function runsOf(encoded: Uint8Array): Runs {
  const known = decoded.get(encoded);
  if (known !== undefined) {
    return known;
  }
  const ends = new Uint32Array(encoded.length);
  const levels = new Uint8Array(encoded.length);
  let count = 0;
  let end = 0;
  let place = 1;
  for (let at = 0; at < encoded.length; at += 1) {
    const part = encoded[at];
    end += (part % digit) * place;
    if (part >= digit) {
      place *= digit;
      continue;
    }
    place = 1;
    at += 1;
    if (at < encoded.length) {
      ends[count] = end;
      levels[count] = encoded[at];
      count += 1;
    }
  }
  const made = { ends: ends.slice(0, count), levels: levels.slice(0, count) };
  decoded.set(encoded, made);
  return made;
}

export function coverageAt(
  { x, y, width, height, runs }: FilledArea,
  point: Point,
): number {
  const across = Math.floor(point.x - x);
  const down = Math.floor(point.y - y);
  if (across < 0 || down < 0 || across >= width || down >= height) {
    return 0;
  }
  const { ends, levels } = runsOf(runs);
  const pixel = down * width + across;
  let low = 0;
  let high = ends.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (ends[middle] > pixel) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low < levels.length ? levels[low] : 0;
}

export function fills(area: FilledArea, point: Point): boolean {
  return coverageAt(area, point) > fullCoverage / 2;
}

export function fillRects({
  width,
  height,
  runs,
}: Pick<FilledArea, 'width' | 'height' | 'runs'>): FilledRect[] {
  const rects: FilledRect[] = [];
  const last = width * height;
  const { ends, levels } = runsOf(runs);
  let at = 0;
  for (let run = 0; run < ends.length; run += 1) {
    const to = Math.min(last, ends[run]);
    const level = levels[run];
    if (level === 0) {
      at = to;
      continue;
    }
    while (at < to) {
      const left = at % width;
      const top = Math.floor(at / width);
      const rows = left === 0 ? Math.floor((to - at) / width) : 0;
      const across = rows > 0 ? width : Math.min(width - left, to - at);
      rects.push({
        left,
        top,
        width: across,
        height: Math.max(1, rows),
        level,
      });
      at += rows > 0 ? rows * width : across;
    }
  }
  return rects;
}
