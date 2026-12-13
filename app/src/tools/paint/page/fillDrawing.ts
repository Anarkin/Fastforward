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
      readonly kind: 'bitmap';
      readonly bitmap: HTMLCanvasElement;
      readonly color: string;
    };

const maxRectsDrawnEachTime = 5_000;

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

function madeDrawing(fill: FillObject): FillDrawing {
  const rects = fillRects(fill);
  if (rects.length > maxRectsDrawnEachTime && typeof document !== 'undefined') {
    const bitmap = document.createElement('canvas');
    bitmap.width = fill.width;
    bitmap.height = fill.height;
    const ctx = bitmap.getContext('2d');
    if (ctx !== null) {
      fillEach(ctx, fill.color, rects, 0, 0);
      return { kind: 'bitmap', bitmap, color: fill.color };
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
  const known = drawings.get(fill.runs);
  const drawing =
    known === undefined ||
    (known.kind === 'bitmap' && known.color !== fill.color)
      ? madeDrawing(fill)
      : known;
  drawings.set(fill.runs, drawing);
  if (drawing.kind === 'bitmap') {
    ctx.drawImage(drawing.bitmap, fill.x, fill.y, fill.width, fill.height);
  } else {
    fillEach(ctx, fill.color, drawing.rects, fill.x, fill.y);
  }
}
