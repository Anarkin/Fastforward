import { hexOf, tryParsedColor } from '../../../lib/shared/cssColor';
import type { Box, Size } from '../../../lib/shared/geometry';
import { count, filtered, record, text } from '../../../lib/shared/schema';
import { moveObject, type PaintObject, type ResizeHandle } from './objects';

export interface PaintCanvas {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly background: string;
}

export interface PaintScene {
  readonly objects: readonly PaintObject[];
  readonly canvas?: PaintCanvas | undefined;
}

export const canvasSizeLimit = 8192;
export const maxBlankPixels = 36_000_000;

const fallbackBlankSize: Size = { width: 1280, height: 720 };

export function clampedBlankSize({ width, height }: Size): Size {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return fallbackBlankSize;
  }
  let nextWidth = Math.max(1, Math.min(canvasSizeLimit, Math.round(width)));
  let nextHeight = Math.max(1, Math.min(canvasSizeLimit, Math.round(height)));
  const pixels = nextWidth * nextHeight;
  if (pixels > maxBlankPixels) {
    const scale = Math.sqrt(maxBlankPixels / pixels);
    nextWidth = Math.max(1, Math.floor(nextWidth * scale));
    nextHeight = Math.max(1, Math.floor(nextHeight * scale));
  }
  return { width: nextWidth, height: nextHeight };
}

const maxOffset = 100_000;
const maxSide = 65_535;

const offsetSchema = count({ min: -maxOffset, max: maxOffset, integer: true });
const sideSchema = count({ min: 1, max: maxSide, integer: true });

function isOpaqueHex(color: string): boolean {
  const parsed = tryParsedColor(color);
  return parsed !== undefined && hexOf(parsed) === color;
}

export const paintCanvasSchema = record({
  x: offsetSchema,
  y: offsetSchema,
  width: sideSchema,
  height: sideSchema,
  background: filtered(text({ max: 7 }), isOpaqueHex),
});

export function hasEdits({ objects, canvas }: PaintScene): boolean {
  return objects.length > 0 || canvas !== undefined;
}

function resizedSide(length: number, by: number, ofImage: number): number {
  return Math.max(
    1,
    Math.min(
      Math.max(length, ofImage, canvasSizeLimit),
      length + Math.round(by),
    ),
  );
}

export function resizedArea(
  { width, height }: Size,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  image: Size,
): Box {
  const west = handle.includes('w');
  const north = handle.includes('n');
  const nextWidth =
    west || handle.includes('e')
      ? resizedSide(width, west ? -dx : dx, image.width)
      : width;
  const nextHeight =
    north || handle.includes('s')
      ? resizedSide(height, north ? -dy : dy, image.height)
      : height;
  return {
    left: west ? width - nextWidth : 0,
    top: north ? height - nextHeight : 0,
    width: nextWidth,
    height: nextHeight,
  };
}

export function resizeScene(
  scene: PaintScene,
  image: Size,
  area: Box,
  background: string,
): PaintScene {
  const before = scene.canvas ?? { x: 0, y: 0, ...image, background };
  if (
    area.left === 0 &&
    area.top === 0 &&
    area.width === before.width &&
    area.height === before.height
  ) {
    return scene;
  }
  const canvas: PaintCanvas = {
    x: before.x - area.left,
    y: before.y - area.top,
    width: area.width,
    height: area.height,
    background: before.background,
  };
  const onImage =
    canvas.x === 0 &&
    canvas.y === 0 &&
    canvas.width === image.width &&
    canvas.height === image.height;
  return {
    objects: scene.objects.map((each) =>
      moveObject(each, -area.left, -area.top),
    ),
    ...(!onImage && { canvas }),
  };
}
