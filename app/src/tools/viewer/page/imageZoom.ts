import type { Box } from '../../../lib/shared/geometry';
import type { Zooming } from '../../../lib/page/zoom';

export interface ImageZoom {
  readonly scale?: number | undefined;
  readonly shown?: number | undefined;
}

const stops: readonly number[] = [
  0.1,
  0.25,
  1 / 3,
  0.5,
  2 / 3,
  0.75,
  1,
  1.5,
  2,
  3,
  4,
  6,
  8,
  12,
  16,
];

const onStop = 1e-3;

export function steppedImage(scale: number, steps: number): number {
  const next =
    steps > 0
      ? stops.filter((stop) => stop > scale * (1 + onStop))
      : stops.filter((stop) => stop < scale * (1 - onStop)).toReversed();
  return next[Math.min(Math.abs(steps), next.length) - 1] ?? scale;
}

export function imageZoomShown(
  zoom: ImageZoom | undefined,
): Omit<Zooming, 'zoomBy' | 'resetZoom'> {
  const drawn = zoom?.scale ?? zoom?.shown;
  return {
    percent: Math.round((drawn ?? 1) * 100),
    canZoomOut: drawn !== undefined && steppedImage(drawn, -1) !== drawn,
    canZoomIn: drawn !== undefined && steppedImage(drawn, 1) !== drawn,
  };
}

export interface ImagePoint {
  readonly across: number;
  readonly down: number;
  readonly x: number;
  readonly y: number;
}

const share = (at: number, from: number, length: number) =>
  length > 0 ? Math.min(1, Math.max(0, (at - from) / length)) : 0;

export function imagePoint(
  image: Box,
  view: Box,
  pointer?: { readonly clientX: number; readonly clientY: number },
): ImagePoint {
  const x = pointer?.clientX ?? view.left + view.width / 2;
  const y = pointer?.clientY ?? view.top + view.height / 2;
  return {
    across: share(x, image.left, image.width),
    down: share(y, image.top, image.height),
    x,
    y,
  };
}

export function scrolledToPoint(
  image: Box,
  { across, down, x, y }: ImagePoint,
): { readonly left: number; readonly top: number } {
  return {
    left: image.left + across * image.width - x,
    top: image.top + down * image.height - y,
  };
}
