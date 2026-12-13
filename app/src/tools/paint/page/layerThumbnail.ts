import type { Box, Size } from '../../../lib/shared/geometry';
import type { PaintCanvas } from '../shared/canvas';
import { fills } from '../shared/fillRuns';
import {
  objectBounds,
  type FillObject,
  type PaintObject,
} from '../shared/objects';
import { drawBase, renderObjects } from './render';

interface Placement {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

const roomCssPx = 4;
const leastStrokeCssPx = 1.5;
const mostEnlarged = 2;

export function placedIn(bounds: Box, tile: Size, room: number): Placement {
  const scale = Math.min(
    mostEnlarged,
    Math.max(1, tile.width - 2 * room) / bounds.width,
    Math.max(1, tile.height - 2 * room) / bounds.height,
  );
  return {
    scale,
    x: tile.width / 2 - (bounds.left + bounds.width / 2) * scale,
    y: tile.height / 2 - (bounds.top + bounds.height / 2) * scale,
  };
}

export function thickened(object: PaintObject, least: number): PaintObject {
  if (object.type === 'pencil' && object.width < least) {
    return { ...object, width: least };
  }
  if (
    object.type === 'box' &&
    object.borderWidth > 0 &&
    object.borderWidth < least
  ) {
    return { ...object, borderWidth: least };
  }
  return object;
}

function drawSampledFill(
  ctx: CanvasRenderingContext2D,
  fill: FillObject,
  { width, height }: Size,
  { scale, x, y }: Placement,
): void {
  ctx.fillStyle = fill.color;
  for (let row = 0; row < height; row += 1) {
    const inkAt = (column: number) =>
      column < width &&
      fills(fill, {
        x: (column + 0.5 - x) / scale,
        y: (row + 0.5 - y) / scale,
      });
    let column = 0;
    while (column < width) {
      const from = column;
      while (inkAt(column)) {
        column += 1;
      }
      if (column > from) {
        ctx.fillRect(from, row, column - from, 1);
      }
      column += 1;
    }
  }
}

export function drawObjectThumbnail(
  ctx: CanvasRenderingContext2D,
  object: PaintObject,
  tile: Size,
  pixelRatio: number,
  imageAsset: (assetId: string) => HTMLImageElement | undefined,
): void {
  const placed = placedIn(objectBounds(object), tile, roomCssPx * pixelRatio);
  ctx.clearRect(0, 0, tile.width, tile.height);
  if (object.type === 'fill') {
    drawSampledFill(ctx, object, tile, placed);
    return;
  }
  const { scale, x, y } = placed;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, x, y);
  renderObjects<HTMLImageElement>(
    ctx,
    [thickened(object, (leastStrokeCssPx * pixelRatio) / scale)],
    { imageAsset },
  );
  ctx.restore();
}

export function drawBaseThumbnail(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  canvas: PaintCanvas | undefined,
  tile: Size,
  pixelRatio: number,
): void {
  const { width, height } = canvas ?? {
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
  const { scale, x, y } = placedIn(
    { left: 0, top: 0, width, height },
    tile,
    roomCssPx * pixelRatio,
  );
  ctx.clearRect(0, 0, tile.width, tile.height);
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, x, y);
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  drawBase<HTMLImageElement>(ctx, image, canvas);
  ctx.restore();
}
