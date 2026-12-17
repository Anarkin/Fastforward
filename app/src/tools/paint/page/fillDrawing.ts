import { fillRects, fullCoverage, type FilledRect } from '../shared/fillRuns';
import type { FillObject } from '../shared/objects';

interface FillContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  fillRect(x: number, y: number, w: number, h: number): void;
}

type FillDrawing =
  | { readonly kind: 'rects'; readonly rects: readonly FilledRect[] }
  | {
      readonly kind: 'bitmaps';
      readonly rects: readonly FilledRect[];
      readonly byColor: Map<string, HTMLCanvasElement>;
    };

const maxRectsDrawnEachTime = 5_000;
const maxCachedColors = 16;
const maxCachedBytes = 64 * 1024 * 1024;
const minCachedColors = 2;

const drawings = new WeakMap<Uint8Array, FillDrawing>();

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
  return Math.max(
    minCachedColors,
    Math.min(maxCachedColors, Math.floor(maxCachedBytes / bytes)),
  );
}

function bitmapForColor(
  fill: FillObject,
  rects: readonly FilledRect[],
  byColor: Map<string, HTMLCanvasElement>,
): HTMLCanvasElement | undefined {
  const existing = byColor.get(fill.color);
  if (existing !== undefined) {
    byColor.delete(fill.color);
    byColor.set(fill.color, existing);
    return existing;
  }
  const bitmap = document.createElement('canvas');
  bitmap.width = fill.width;
  bitmap.height = fill.height;
  const ctx = bitmap.getContext('2d');
  if (ctx === null) {
    return undefined;
  }
  fillEach(ctx, fill.color, rects, 0, 0);
  const limit = colorCapacityFor(fill.width, fill.height);
  while (byColor.size >= limit) {
    const oldest = byColor.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    const evicted = byColor.get(oldest);
    byColor.delete(oldest);
    if (evicted !== undefined) {
      evicted.width = 0;
      evicted.height = 0;
    }
  }
  byColor.set(fill.color, bitmap);
  return bitmap;
}

function madeDrawing(fill: FillObject): FillDrawing {
  const rects = fillRects(fill);
  if (rects.length > maxRectsDrawnEachTime && typeof document !== 'undefined') {
    const byColor = new Map<string, HTMLCanvasElement>();
    if (bitmapForColor(fill, rects, byColor) !== undefined) {
      return { kind: 'bitmaps', rects, byColor };
    }
  }
  return { kind: 'rects', rects };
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
  if (drawing === undefined) {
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
