import type { Box, Size } from '../../../lib/shared/geometry';
import { canvasSizeLimit, clampedBlankSize } from '../shared/canvas';

export const canvasFrameRoom = 12;

const offGrid = 0.01;

const wholeDevicePixels = (length: number, pixelRatio: number): number =>
  Math.floor(length * pixelRatio + offGrid);

export function viewSize({ width, height }: Size, pixelRatio: number): Size {
  return {
    width: wholeDevicePixels(width, pixelRatio) / pixelRatio,
    height: wholeDevicePixels(height, pixelRatio) / pixelRatio,
  };
}

const withoutRoom = ({ width, height }: Size): Size => ({
  width: Math.max(0, width - 2 * canvasFrameRoom),
  height: Math.max(0, height - 2 * canvasFrameRoom),
});

export function blankSize(view: Size, pixelRatio: number): Size {
  const { width, height } = withoutRoom(view);
  const side = (length: number) =>
    Math.min(
      canvasSizeLimit,
      Math.max(1, wholeDevicePixels(length, pixelRatio)),
    );
  return clampedBlankSize({ width: side(width), height: side(height) });
}

export function fittedSize(real: Size, view: Size): Size {
  const { width, height } = withoutRoom(view);
  const fit = Math.min(1, width / real.width, height / real.height);
  return {
    width: Math.max(1, real.width * fit),
    height: Math.max(1, real.height * fit),
  };
}

function framedSide(
  start: number,
  length: number,
  deviceScale: number,
  pixelRatio: number,
): readonly [start: number, length: number] {
  const from = Math.round(Math.floor(start) * deviceScale);
  const to = Math.round(Math.ceil(start + length) * deviceScale);
  return [from / pixelRatio, Math.max(1, to - from) / pixelRatio];
}

export function framedArea(
  area: Box,
  size: Size,
  shown: Size,
  pixelRatio: number,
): Box {
  const [left, width] = framedSide(
    area.left,
    area.width,
    (shown.width * pixelRatio) / size.width,
    pixelRatio,
  );
  const [top, height] = framedSide(
    area.top,
    area.height,
    (shown.height * pixelRatio) / size.height,
    pixelRatio,
  );
  return { left, top, width, height };
}
