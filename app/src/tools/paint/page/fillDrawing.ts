import { fillRects, fullCoverage, type FilledRect } from '../shared/fillRuns';
import type { FillObject } from '../shared/objects';

interface FillContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  fillRect(x: number, y: number, w: number, h: number): void;
}

interface CachedBitmap {
  readonly byColor: Map<string, CachedBitmap>;
  readonly color: string;
  readonly canvas: HTMLCanvasElement;
  readonly bytes: number;
}

type FillDrawing =
  | {
      readonly kind: 'rects';
      readonly width: number;
      readonly height: number;
      readonly rects: readonly FilledRect[];
    }
  | {
      readonly kind: 'bitmaps';
      readonly width: number;
      readonly height: number;
      readonly rects: readonly FilledRect[];
      readonly byColor: Map<string, CachedBitmap>;
    };

const maxRectsDrawnEachTime = 5_000;
const maxCachedColors = 16;
const maxCachedBytes = 64 * 1024 * 1024;
const maxGlobalCachedBytes = 128 * 1024 * 1024;
const minCachedColors = 2;

const drawings = new WeakMap<Uint8Array, FillDrawing>();
const globalBitmaps = new Set<CachedBitmap>();
let globalCachedBytes = 0;

function evictBitmap(entry: CachedBitmap): void {
  if (entry.byColor.get(entry.color) === entry) {
    entry.byColor.delete(entry.color);
  }
  if (globalBitmaps.delete(entry)) {
    globalCachedBytes -= entry.bytes;
  }
  entry.canvas.width = 0;
  entry.canvas.height = 0;
}

function evictAll(byColor: Map<string, CachedBitmap>): void {
  for (const entry of Array.from(byColor.values())) {
    evictBitmap(entry);
  }
}

let finalizer: FinalizationRegistry<Map<string, CachedBitmap>> | undefined;
let finalizerCtor: typeof FinalizationRegistry | undefined;

function trackFill(runs: Uint8Array, byColor: Map<string, CachedBitmap>): void {
  if (typeof FinalizationRegistry === 'undefined') {
    return;
  }
  if (finalizer === undefined || finalizerCtor !== FinalizationRegistry) {
    finalizerCtor = FinalizationRegistry;
    finalizer = new FinalizationRegistry<Map<string, CachedBitmap>>(evictAll);
  }
  finalizer.register(runs, byColor);
}

function trimGlobalCache(
  activeByColor: Map<string, CachedBitmap>,
  neededBytes: number,
  protectedColors: number,
): void {
  if (globalCachedBytes + neededBytes <= maxGlobalCachedBytes) {
    return;
  }
  for (const entry of globalBitmaps) {
    if (globalCachedBytes + neededBytes <= maxGlobalCachedBytes) {
      return;
    }
    if (
      entry.byColor === activeByColor &&
      activeByColor.size <= protectedColors
    ) {
      continue;
    }
    evictBitmap(entry);
  }
  for (const entry of globalBitmaps) {
    if (globalCachedBytes + neededBytes <= maxGlobalCachedBytes) {
      return;
    }
    evictBitmap(entry);
  }
}

function fillEach(
  ctx: FillContext,
  color: string,
  rects: readonly FilledRect[],
  x: number,
  y: number,
): void {
  ctx.fillStyle = color;
  for (const { left, top, width, height, level } of rects) {
    ctx.globalAlpha = level / fullCoverage;
    ctx.fillRect(x + left, y + top, width, height);
  }
  ctx.globalAlpha = 1;
}

function colorCapacityFor(width: number, height: number): number {
  const bytes = Math.max(1, width * height * 4);
  const globalFit = Math.floor(maxGlobalCachedBytes / bytes);
  if (bytes > maxCachedBytes || globalFit < 1) {
    return 0;
  }
  const floor = Math.min(minCachedColors, globalFit);
  return Math.max(
    floor,
    Math.min(maxCachedColors, Math.floor(maxCachedBytes / bytes)),
  );
}

function bitmapForColor(
  fill: FillObject,
  rects: readonly FilledRect[],
  byColor: Map<string, CachedBitmap>,
): HTMLCanvasElement | undefined {
  const existing = byColor.get(fill.color);
  if (existing !== undefined) {
    byColor.delete(fill.color);
    byColor.set(fill.color, existing);
    globalBitmaps.delete(existing);
    globalBitmaps.add(existing);
    return existing.canvas;
  }
  const limit = colorCapacityFor(fill.width, fill.height);
  if (limit < 1) {
    return undefined;
  }
  const bytes = Math.max(1, fill.width * fill.height * 4);
  const bitmap = document.createElement('canvas');
  bitmap.width = fill.width;
  bitmap.height = fill.height;
  const ctx = bitmap.getContext('2d');
  if (ctx === null) {
    return undefined;
  }
  fillEach(ctx, fill.color, rects, 0, 0);
  while (byColor.size >= limit) {
    const oldest = byColor.values().next().value;
    if (oldest === undefined) {
      break;
    }
    evictBitmap(oldest);
  }
  const protectedColors = Math.min(minCachedColors, limit);
  trimGlobalCache(byColor, bytes, protectedColors);
  const entry: CachedBitmap = {
    byColor,
    color: fill.color,
    canvas: bitmap,
    bytes,
  };
  byColor.set(fill.color, entry);
  globalBitmaps.add(entry);
  globalCachedBytes += bytes;
  return bitmap;
}

function madeDrawing(fill: FillObject): FillDrawing {
  const rects = fillRects(fill);
  if (rects.length > maxRectsDrawnEachTime && typeof document !== 'undefined') {
    const byColor = new Map<string, CachedBitmap>();
    if (bitmapForColor(fill, rects, byColor) !== undefined) {
      trackFill(fill.runs, byColor);
      return {
        kind: 'bitmaps',
        width: fill.width,
        height: fill.height,
        rects,
        byColor,
      };
    }
  }
  return { kind: 'rects', width: fill.width, height: fill.height, rects };
}

export function drawFill(
  ctx: FillContext & {
    drawImage(
      image: HTMLCanvasElement,
      dx: number,
      dy: number,
      dw: number,
      dh: number,
    ): void;
  },
  fill: FillObject,
): void {
  let drawing = drawings.get(fill.runs);
  if (
    drawing === undefined ||
    drawing.width !== fill.width ||
    drawing.height !== fill.height
  ) {
    if (drawing?.kind === 'bitmaps') {
      for (const entry of drawing.byColor.values()) {
        evictBitmap(entry);
      }
    }
    drawing = madeDrawing(fill);
    drawings.set(fill.runs, drawing);
  }
  if (drawing.kind === 'bitmaps') {
    const bitmap = bitmapForColor(fill, drawing.rects, drawing.byColor);
    if (bitmap !== undefined) {
      ctx.drawImage(bitmap, fill.x, fill.y, fill.width, fill.height);
      return;
    }
  }
  fillEach(ctx, fill.color, drawing.rects, fill.x, fill.y);
}
