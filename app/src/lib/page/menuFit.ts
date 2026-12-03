import { withinHalfDevicePixel } from './devicePixels';
import { menuGap } from './menuControls';

export interface MenuFit {
  readonly tallest: number | undefined;
  readonly moved: number;
}

interface MenuBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom?: number;
}

interface View {
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
}

function sameLength(
  length: number | undefined,
  other: number | undefined,
  ratio: number,
): boolean {
  return length === undefined || other === undefined
    ? length === other
    : withinHalfDevicePixel(length, other, ratio);
}

export function menuFit(
  fit: MenuFit | undefined,
  box: MenuBox,
  scrollHeight: number,
  scrolls: boolean,
  view: View,
  opens: 'down' | 'up' = 'down',
): MenuFit | undefined {
  if (box.right <= box.left) {
    return undefined;
  }
  const room =
    opens === 'up'
      ? (box.bottom ?? box.top) - menuGap
      : view.height - box.top - menuGap;
  const tallest = scrolls && scrollHeight > room ? room : undefined;
  const was = fit?.moved ?? 0;
  const left = box.left + was;
  const past = box.right + was - (view.width - menuGap);
  const toPixels = (length: number, rounding: (value: number) => number) =>
    rounding(length * view.ratio) / view.ratio;
  const moved =
    left < 0
      ? toPixels(left - menuGap, Math.floor)
      : past <= 0
        ? 0
        : past <= left - menuGap
          ? toPixels(past, Math.ceil)
          : toPixels(Math.max(0, left - menuGap), Math.floor);
  return sameLength(fit?.tallest, tallest, view.ratio) &&
    withinHalfDevicePixel(was, moved, view.ratio)
    ? undefined
    : { tallest, moved };
}
