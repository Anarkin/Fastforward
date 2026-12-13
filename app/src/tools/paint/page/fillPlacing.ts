import type { Box } from '../../../lib/shared/geometry';
import { encodeRuns, fullCoverage, type FilledArea } from '../shared/fillRuns';
import { objectBounds, type PaintObject } from '../shared/objects';
import { deepestEdge, softArea } from './fillEdges';
import type { Flood } from './floodFill';

export type DrawnApart = (
  objects: readonly PaintObject[],
  box: Box,
) => Uint8ClampedArray | undefined;

const nearby = 2;
const leastPainted = 16;
const mostlyPainted = fullCoverage / 2;

function grownWithin(
  { left, top, width, height }: Box,
  by: number,
  limit: Box,
): Box {
  const from = Math.max(limit.left, Math.floor(left) - by);
  const above = Math.max(limit.top, Math.floor(top) - by);
  const to = Math.min(limit.left + limit.width, Math.ceil(left + width) + by);
  const below = Math.min(
    limit.top + limit.height,
    Math.ceil(top + height) + by,
  );
  return {
    left: from,
    top: above,
    width: Math.max(0, to - from),
    height: Math.max(0, below - above),
  };
}

function meets(
  { filled, size }: Flood,
  pixels: Uint8ClampedArray,
  box: Box,
): 'covers' | 'edges' | 'apart' {
  const isFilled = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < size.width &&
    y < size.height &&
    filled[y * size.width + x] === 1;
  const isDeep = (x: number, y: number) => {
    const left = Math.max(0, x - 1);
    const right = Math.min(size.width - 1, x + 1);
    const bottom = Math.min(size.height - 1, y + 1);
    for (let row = Math.max(0, y - 1); row <= bottom; row += 1) {
      for (let column = left; column <= right; column += 1) {
        if (!isFilled(column, row)) {
          return false;
        }
      }
    }
    return true;
  };
  const isNear = (x: number, y: number) => {
    for (let down = -nearby; down <= nearby; down += 1) {
      for (let across = -nearby; across <= nearby; across += 1) {
        if (isFilled(x + across, y + down)) {
          return true;
        }
      }
    }
    return false;
  };
  let edges = false;
  for (let row = 0; row < box.height; row += 1) {
    for (let column = 0; column < box.width; column += 1) {
      const alpha = pixels[(row * box.width + column) * 4 + 3];
      if (alpha === 0) {
        continue;
      }
      const x = box.left + column;
      const y = box.top + row;
      if (isFilled(x, y)) {
        if (alpha > mostlyPainted || (alpha > leastPainted && isDeep(x, y))) {
          return 'covers';
        }
      } else {
        edges ||= isNear(x, y);
      }
    }
  }
  return edges ? 'edges' : 'apart';
}

function indexUnderEdges(
  flood: Flood,
  around: Box,
  objects: readonly PaintObject[],
  drawn: DrawnApart,
): number {
  let index = objects.length;
  for (let at = objects.length - 1; at >= 0; at -= 1) {
    const object = objects[at];
    const box = grownWithin(objectBounds(object), nearby, around);
    if (box.width === 0 || box.height === 0) {
      continue;
    }
    const pixels = drawn([object], box);
    const met = pixels === undefined ? 'covers' : meets(flood, pixels, box);
    if (met === 'covers') {
      break;
    }
    if (met === 'edges') {
      index = at;
    }
  }
  return index;
}

export function placedFill(
  flood: Flood,
  objects: readonly PaintObject[],
  drawn: DrawnApart,
): { readonly index: number; readonly area: FilledArea } {
  const { filled, size, bounds } = flood;
  const around = grownWithin(bounds, deepestEdge + 2, {
    left: 0,
    top: 0,
    ...size,
  });
  const index = indexUnderEdges(flood, around, objects, drawn);
  const pixels =
    index === objects.length ? undefined : drawn(objects.slice(index), around);
  if (pixels === undefined) {
    return {
      index: objects.length,
      area: {
        x: bounds.left,
        y: bounds.top,
        width: bounds.width,
        height: bounds.height,
        runs: encodeRuns(
          filled.map((each) => each * fullCoverage),
          size.width,
          bounds,
        ),
      },
    };
  }
  return { index, area: softArea(flood, around, pixels) };
}
