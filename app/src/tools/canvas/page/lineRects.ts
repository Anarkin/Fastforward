import { wayBits, type Way } from './screen';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CellArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function strokeOf(ratio: number): number {
  return Math.max(1, Math.floor(ratio + 0.01));
}

const rect = (x: number, y: number, right: number, bottom: number): Rect => ({
  x,
  y,
  width: right - x,
  height: bottom - y,
});

export interface ArmRect extends Rect {
  readonly way: Way;
}

export function lineRects(
  { x, y, width, height }: CellArea,
  bits: number,
  stroke: number,
  upright = stroke,
): ArmRect[] {
  const right = x + width;
  const bottom = y + height;
  const cx = x + Math.floor((width - upright) / 2);
  const cy = y + Math.floor((height - stroke) / 2);
  const arms: Readonly<Record<Way, Rect>> = {
    up: rect(cx, y, cx + upright, cy + stroke),
    down: rect(cx, cy, cx + upright, bottom),
    left: rect(x, cy, cx + upright, cy + stroke),
    right: rect(cx, cy, right, cy + stroke),
  };
  return (['up', 'down', 'left', 'right'] as const).flatMap((way) =>
    (bits & wayBits[way]) === 0 ? [] : [{ ...arms[way], way }],
  );
}

export function arrowRects(
  { x, y, width, height }: CellArea,
  way: Way,
  stroke: number,
): Rect[] {
  const cx = x + Math.floor((width - stroke) / 2);
  const cy = y + Math.floor((height - stroke) / 2);
  const half = Math.max(1, Math.floor((width - stroke) / 2));
  const rects: Rect[] = [];
  const tipDown = y + height + cy - y + stroke;
  const tipUp = y - (y + height - cy);
  const tipRight = x + width + cx - x + stroke;
  const tipLeft = x - (x + width - cx);
  switch (way) {
    case 'down': {
      const base = tipDown - half - 1;
      rects.push(rect(cx, y, cx + stroke, base));
      for (let step = 0; step <= half; step++) {
        const reach = half - step;
        rects.push(
          rect(cx - reach, base + step, cx + stroke + reach, base + step + 1),
        );
      }
      break;
    }
    case 'up': {
      const base = tipUp + half + 1;
      rects.push(rect(cx, base, cx + stroke, y + height));
      for (let step = 0; step <= half; step++) {
        const reach = half - step;
        rects.push(
          rect(cx - reach, base - step - 1, cx + stroke + reach, base - step),
        );
      }
      break;
    }
    case 'right': {
      const base = tipRight - half - 1;
      rects.push(rect(x, cy, base, cy + stroke));
      for (let step = 0; step <= half; step++) {
        const reach = half - step;
        rects.push(
          rect(base + step, cy - reach, base + step + 1, cy + stroke + reach),
        );
      }
      break;
    }
    case 'left': {
      const base = tipLeft + half + 1;
      rects.push(rect(base, cy, x + width, cy + stroke));
      for (let step = 0; step <= half; step++) {
        const reach = half - step;
        rects.push(
          rect(base - step - 1, cy - reach, base - step, cy + stroke + reach),
        );
      }
      break;
    }
    default:
      return way satisfies never;
  }
  return rects.filter((each) => each.width > 0 && each.height > 0);
}
