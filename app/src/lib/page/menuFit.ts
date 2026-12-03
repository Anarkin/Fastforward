import { withinHalfDevicePixel } from './devicePixels';
import { menuGap } from './menuControls';

const pixelSlack = 1e-6;

const measuringSlack = 0.25;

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
  const exact =
    left < 0 ? left - menuGap : Math.max(0, Math.min(past, left - menuGap));
  const placed = (left - exact) * view.ratio;
  const onPixels =
    (exact > 0
      ? Math.floor(placed + pixelSlack)
      : exact < 0
        ? Math.ceil(placed - pixelSlack)
        : Math.round(placed)) / view.ratio;
  const moved = left - onPixels;
  const settled =
    fit === undefined
      ? Math.abs(moved) < pixelSlack
      : Math.abs(was - moved) * view.ratio < measuringSlack ||
        withinHalfDevicePixel(was, exact, view.ratio);
  return sameLength(fit?.tallest, tallest, view.ratio) && settled
    ? undefined
    : { tallest, moved };
}
