import type { Wheel } from './wheelTurns';
import { notchesOf, onRow } from './wheelTurns';

declare module 'react' {
  interface CSSProperties {
    readonly '--zoom'?: number;
    readonly '--text-zoom'?: number;
    readonly '--monospace-font-size'?: string;
  }
}

export interface ZoomBase {
  readonly size: number;
  readonly ch: number;
  readonly advance: number;
  readonly ratio: number;
}

export interface Zooming {
  readonly percent: number;
  readonly canZoomOut: boolean;
  readonly canZoomIn: boolean;
  readonly zoomBy: (steps: number) => void;
  readonly resetZoom: () => void;
}

export interface ZoomedFont {
  readonly scale: number;
  readonly fontScale: number;
  readonly fontSize: number | undefined;
}

export type TextZoom = Zooming & ZoomedFont;

export type ZoomShown = Omit<TextZoom, 'zoomBy' | 'resetZoom'>;

const unmeasured: ZoomShown = {
  scale: 1,
  fontScale: 1,
  fontSize: undefined,
  percent: 100,
  canZoomOut: false,
  canZoomIn: false,
};

export const noZoom: TextZoom = {
  ...unmeasured,
  zoomBy: () => undefined,
  resetZoom: () => undefined,
};

const leastAdvance = 2;

const mostTimes = 3;

const notch = 100;

const pinchStep = 10;

const asPlaced = 1;

export function steppedZoom(step: number, by: number, advance: number): number {
  const least = Math.max(leastAdvance, Math.ceil(advance / 2)) - advance;
  const most = mostTimes * advance - advance;
  return Math.min(most, Math.max(least, step + by));
}

export function fontSizeFor(
  step: number,
  { size, ch, advance, ratio }: ZoomBase,
): number | undefined {
  const kept = steppedZoom(step, 0, advance);
  return kept === 0 ? undefined : (size * (advance + kept)) / ratio / ch;
}

export function zoomShown(step: number, base: ZoomBase | undefined): ZoomShown {
  if (base === undefined) {
    return unmeasured;
  }
  const { advance, size } = base;
  const kept = steppedZoom(step, 0, advance);
  const fontSize = fontSizeFor(kept, base);
  return {
    percent: Math.round((100 * (advance + kept)) / advance),
    canZoomOut: steppedZoom(kept, -1, advance) !== kept,
    canZoomIn: steppedZoom(kept, 1, advance) !== kept,
    scale: (advance + kept) / advance,
    fontScale: fontSize === undefined ? 1 : fontSize / size,
    fontSize,
  };
}

export function fontZoomed({ scale, fontScale, fontSize }: ZoomedFont): {
  readonly 'data-font-zoomed'?: '';
  readonly style?: React.CSSProperties;
} {
  return fontSize === undefined
    ? {}
    : {
        'data-font-zoomed': '',
        style: {
          '--zoom': scale,
          '--text-zoom': fontScale,
          '--monospace-font-size': `${fontSize}px`,
        },
      };
}

export function rowsBefore(offset: number, rowHeight: number): number {
  return Math.floor(offset / rowHeight + onRow);
}

export function stillAt(placed: number | undefined, now: number): boolean {
  return placed !== undefined && Math.abs(placed - now) < asPlaced;
}

export interface Placed {
  readonly top: number;
  readonly wanted: number;
}

export function stillPlaced(
  placed: Placed | undefined,
  now: number,
  most: number,
): boolean {
  return (
    placed !== undefined &&
    (stillAt(placed.top, now) || (placed.wanted > now && now > most - asPlaced))
  );
}

function turnBy(
  total: number,
  step: number,
): { readonly steps: number; readonly rest: number } {
  const turned = Math.trunc(total / step + (total > 0 ? onRow : -onRow));
  const rest = total - turned * step;
  return { steps: 0 - turned, rest: Math.abs(rest) < onRow ? 0 : rest };
}

export const pinchTurn = (rest: number, deltaY: number) =>
  turnBy(rest + deltaY, pinchStep);

type ZoomWheel = Wheel & {
  readonly deltaX?: number;
  readonly wheelDeltaX?: number;
};

export function zoomTurn(
  rest: number,
  { deltaX = 0, deltaY, deltaMode, wheelDeltaX = 0, wheelDeltaY }: ZoomWheel,
): { readonly steps: number; readonly rest: number } {
  const along = deltaY || deltaX;
  const notches = notchesOf({
    deltaY: along,
    deltaMode,
    wheelDeltaY: wheelDeltaY || wheelDeltaX,
  });
  if (notches !== undefined) {
    return { steps: -notches, rest: 0 };
  }
  return turnBy(rest + along, notch);
}
