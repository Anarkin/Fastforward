import type { Box, Size } from '../../../lib/shared/geometry';
import { encodeRuns, fullCoverage, type FilledArea } from '../shared/fillRuns';
import type { Flood } from './floodFill';

export const deepestEdge = 32;

const solid = 250;
const nearlySolid = 216;
const largestSpeck = 8;
const undecided = 4;
const beyond = 3;
const others = 2;
const ours = 1;
const unclaimed = 0;
const sides = 4;

interface Pixels {
  readonly stride: number;
  readonly inside: Uint8Array;
  readonly alphas: Uint8Array;
  readonly beside: readonly number[];
  readonly each: (visit: (at: number) => void) => void;
}

function bordered(
  { filled, size }: Flood,
  around: Box,
  drawn: Uint8ClampedArray,
): Pixels {
  const stride = around.width + 2;
  const inside = new Uint8Array(stride * (around.height + 2));
  const alphas = new Uint8Array(inside.length);
  for (let row = 0; row < around.height; row += 1) {
    for (let column = 0; column < around.width; column += 1) {
      const at = (row + 1) * stride + column + 1;
      const flooded =
        filled[(around.top + row) * size.width + around.left + column];
      inside[at] = flooded;
      alphas[at] =
        flooded === 1 ? 0 : drawn[(row * around.width + column) * 4 + 3];
    }
  }
  return {
    stride,
    inside,
    alphas,
    beside: [
      -stride,
      -1,
      1,
      stride,
      -stride - 1,
      -stride + 1,
      stride - 1,
      stride + 1,
    ],
    each: (visit) => {
      for (let row = 1; row <= around.height; row += 1) {
        const start = row * stride;
        for (let at = start + 1; at <= start + around.width; at += 1) {
          visit(at);
        }
      }
    },
  };
}

function decideBare(
  from: number,
  claims: Uint8Array,
  { inside, beside }: Pixels,
): void {
  const found = [from];
  let claim = unclaimed;
  for (let next = 0; next < found.length && claim === unclaimed; next += 1) {
    for (const [direction, step] of beside.entries()) {
      const at = found[next] + step;
      if (
        (inside[at] === 1 && direction < sides) ||
        claims[at] === others ||
        claims[at] === beyond ||
        found.length > largestSpeck
      ) {
        claim = others;
        break;
      }
      if (claims[at] === undecided && !found.includes(at)) {
        found.push(at);
      }
    }
  }
  for (const at of found) {
    claims[at] = claim;
  }
}

interface Claims {
  readonly claims: Uint8Array;
  readonly origins: Int32Array;
}

function claimed(pixels: Pixels): Claims {
  const { inside, alphas, beside, each } = pixels;
  const claims = new Uint8Array(inside.length).fill(beyond);
  const depths = new Uint8Array(inside.length);
  const origins = new Int32Array(inside.length);
  const waiting = Array.from({ length: fullCoverage + 1 }, (): number[] => []);
  const bySide = beside.slice(0, sides);
  const claimForFlood = (at: number) => {
    claims[at] = ours;
    waiting[alphas[at]].push(at);
  };
  each((at) => {
    if (inside[at] === 1) {
      claims[at] = ours;
    } else if (
      bySide.some((step) => inside[at + step] === 1) &&
      (alphas[at] > 0 || beside.some((step) => alphas[at + step] > 0))
    ) {
      claimForFlood(at);
    } else {
      claims[at] = alphas[at] === 0 ? undecided : unclaimed;
    }
  });
  each((at) => {
    if (claims[at] === undecided) {
      decideBare(at, claims, pixels);
    }
  });
  const isBareOutside = (at: number) =>
    claims[at] === others && alphas[at] === 0;
  each((at) => {
    if (
      claims[at] === unclaimed &&
      beside.some((step) => inside[at + step] === 1) &&
      !bySide.some((step) => isBareOutside(at + step))
    ) {
      claimForFlood(at);
    }
  });
  each((at) => {
    if (
      claims[at] === unclaimed &&
      alphas[at] < solid &&
      beside.some((step) => isBareOutside(at + step))
    ) {
      claims[at] = others;
      waiting[alphas[at]].push(at);
    }
  });
  for (let level = 0; level < waiting.length; level += 1) {
    const reached = waiting[level];
    for (let next = 0; next < reached.length; next += 1) {
      const from = reached[next];
      const depth = depths[from] + 1;
      const stops =
        claims[from] === ours
          ? depth > deepestEdge
          : alphas[from] >= nearlySolid;
      if (stops) {
        continue;
      }
      for (const step of beside) {
        const at = from + step;
        if (
          claims[at] === unclaimed &&
          (claims[from] === ours || alphas[at] < solid)
        ) {
          claims[at] = claims[from];
          origins[at] = from;
          depths[at] = Math.min(depth, deepestEdge);
          waiting[Math.max(level, alphas[at])].push(at);
        }
      }
    }
  }
  return { claims, origins };
}

function coverageOf(pixels: Pixels): Uint8Array {
  const { inside, alphas, beside, each } = pixels;
  const { claims, origins } = claimed(pixels);
  const isFull = (at: number) =>
    inside[at] === 1 || (claims[at] === ours && alphas[at] < solid);
  const coverage = new Uint8Array(inside.length);
  each((at) => {
    if (isFull(at)) {
      coverage[at] = fullCoverage;
      for (
        let under = origins[at];
        under > 0 && !isFull(under);
        under = origins[under]
      ) {
        coverage[under] = fullCoverage;
      }
      return;
    }
    if (alphas[at] < solid) {
      return;
    }
    for (const step of beside) {
      const next = at + step;
      if (claims[next] === ours && alphas[next] < solid) {
        coverage[at] = Math.max(coverage[at], fullCoverage - alphas[next]);
      }
    }
  });
  return coverage;
}

function coveredBox(
  coverage: Uint8Array,
  stride: number,
  { width, height }: Size,
): Box {
  let left = width;
  let right = 1;
  let top = height;
  let bottom = 1;
  for (let row = 1; row <= height; row += 1) {
    for (let column = 1; column <= width; column += 1) {
      if (coverage[row * stride + column] > 0) {
        left = Math.min(left, column);
        right = Math.max(right, column);
        top = Math.min(top, row);
        bottom = Math.max(bottom, row);
      }
    }
  }
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

export function softArea(
  flood: Flood,
  around: Box,
  drawn: Uint8ClampedArray,
): FilledArea {
  const pixels = bordered(flood, around, drawn);
  const coverage = coverageOf(pixels);
  const box = coveredBox(coverage, pixels.stride, around);
  return {
    x: around.left + box.left - 1,
    y: around.top + box.top - 1,
    width: box.width,
    height: box.height,
    runs: encodeRuns(coverage, pixels.stride, box),
  };
}
