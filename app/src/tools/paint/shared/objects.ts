import type { Box, Point, Size } from '../../../lib/shared/geometry';
import {
  count,
  decoderSchema,
  filtered,
  flag,
  list,
  oneOf,
  optional,
  record,
  tagged,
  text,
  typed,
} from '../../../lib/shared/schema';
import { isPaintColor } from './palette';

export type PaintToolKind = 'select' | 'pencil' | 'text' | 'rectangle';

export type PaintFont = 'sans' | 'mono';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const resizeHandles: readonly ResizeHandle[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
];

export interface PencilObject {
  readonly id: string;
  readonly type: 'pencil';
  readonly color: string;
  readonly width: number;
  readonly x: number;
  readonly y: number;
  readonly points: readonly Point[];
}

export interface BoxObject {
  readonly id: string;
  readonly type: 'box';
  readonly color: string;
  readonly borderWidth: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly text: string;
  readonly font: PaintFont;
  readonly fontSizeEm: number;
  readonly autoWidth?: boolean;
}

export interface ImageObject {
  readonly id: string;
  readonly type: 'image';
  readonly assetId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type ResizableObject = BoxObject | ImageObject;

export type PaintObject = PencilObject | BoxObject | ImageObject;

const maxCoord = 100_000;
const maxObjects = 2_000;
const maxPencilPoints = 50_000;
const maxTotalPencilPoints = 100_000;
const maxTextLength = 32_768;
const maxTotalTextLength = 262_144;
const minBoxSize = 4;

const coordSchema = count({ min: -maxCoord, max: maxCoord });
const pointSchema = record({ x: coordSchema, y: coordSchema });
const colorSchema = filtered(text({ max: 16 }), isPaintColor);
const fontSchema = oneOf(['sans', 'mono'] as const);
const assetIdSchema = filtered(text({ max: 64 }), (id) => id.length > 0);

const paintObjectDecoder = tagged(
  'type',
  typed('pencil', {
    id: text({ max: 64 }),
    color: colorSchema,
    width: count({ min: 1, max: 64 }),
    x: coordSchema,
    y: coordSchema,
    points: list(pointSchema, { min: 1, max: maxPencilPoints, whole: true }),
  }),
  typed('box', {
    id: text({ max: 64 }),
    color: colorSchema,
    borderWidth: count({ min: 0, max: 64 }),
    x: coordSchema,
    y: coordSchema,
    width: count({ min: 1, max: maxCoord }),
    height: count({ min: 1, max: maxCoord }),
    text: text({ max: maxTextLength }),
    font: fontSchema,
    fontSizeEm: count({ min: 0.25, max: 32 }),
    autoWidth: optional(flag()),
  }),
  typed('image', {
    id: text({ max: 64 }),
    assetId: assetIdSchema,
    x: coordSchema,
    y: coordSchema,
    width: count({ min: 1, max: maxCoord }),
    height: count({ min: 1, max: maxCoord }),
  }),
);

function withinObjectLimits(objects: readonly PaintObject[]): boolean {
  let totalPoints = 0;
  let totalText = 0;
  for (const object of objects) {
    if (object.type === 'pencil') {
      totalPoints += object.points.length;
      if (totalPoints > maxTotalPencilPoints) {
        return false;
      }
    } else if (object.type === 'box') {
      totalText += object.text.length;
      if (totalText > maxTotalTextLength) {
        return false;
      }
    }
  }
  return true;
}

export const paintObjectsSchema = filtered(
  list(decoderSchema(paintObjectDecoder), {
    max: maxObjects,
    whole: true,
  }),
  withinObjectLimits,
);

export function isResizableObject(
  object: PaintObject | undefined,
): object is ResizableObject {
  return object?.type === 'box' || object?.type === 'image';
}

export function boxTextPadding(borderWidth: number): number {
  return borderWidth > 0 ? Math.ceil(borderWidth / 2) + 6 : 0;
}

export function objectBounds(object: PaintObject): Box {
  if (object.type === 'box') {
    const pad = object.borderWidth > 0 ? object.borderWidth / 2 : 0;
    return {
      left: object.x - pad,
      top: object.y - pad,
      width: Math.max(1, object.width + pad * 2),
      height: Math.max(1, object.height + pad * 2),
    };
  }
  if (object.type === 'image') {
    return {
      left: object.x,
      top: object.y,
      width: Math.max(1, object.width),
      height: Math.max(1, object.height),
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of object.points) {
    const px = object.x + point.x;
    const py = object.y + point.y;
    if (px < minX) {
      minX = px;
    }
    if (py < minY) {
      minY = py;
    }
    if (px > maxX) {
      maxX = px;
    }
    if (py > maxY) {
      maxY = py;
    }
  }
  if (!Number.isFinite(minX)) {
    return { left: object.x, top: object.y, width: 1, height: 1 };
  }
  const pad = object.width / 2;
  return {
    left: minX - pad,
    top: minY - pad,
    width: Math.max(1, maxX - minX + pad * 2),
    height: Math.max(1, maxY - minY + pad * 2),
  };
}

export function moveObject(
  object: PaintObject,
  dx: number,
  dy: number,
): PaintObject {
  if (dx === 0 && dy === 0) {
    return object;
  }
  return {
    ...object,
    x: object.x + dx,
    y: object.y + dy,
  };
}

export function normalizeRect(anchor: Point, current: Point): Box {
  const left = Math.min(anchor.x, current.x);
  const top = Math.min(anchor.y, current.y);
  return {
    left,
    top,
    width: Math.abs(current.x - anchor.x),
    height: Math.abs(current.y - anchor.y),
  };
}

export function resizeBox<T extends ResizableObject>(
  box: T,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  options?: { readonly preserveAspect?: boolean },
): T {
  let left = box.x;
  let top = box.y;
  let right = box.x + box.width;
  let bottom = box.y + box.height;

  const isWest = handle.includes('w');
  const isEast = handle.includes('e');
  const isNorth = handle.includes('n');
  const isSouth = handle.includes('s');
  const horizontal = isWest || isEast;
  const isCorner = horizontal && (isNorth || isSouth);

  if (isWest) {
    left = Math.min(right - minBoxSize, left + dx);
  }
  if (isEast) {
    right = Math.max(left + minBoxSize, right + dx);
  }
  if (isNorth) {
    top = Math.min(bottom - minBoxSize, top + dy);
  }
  if (isSouth) {
    bottom = Math.max(top + minBoxSize, bottom + dy);
  }

  let nextWidth = Math.max(minBoxSize, right - left);
  let nextHeight = Math.max(minBoxSize, bottom - top);

  if (
    options?.preserveAspect === true &&
    isCorner &&
    box.width > 0 &&
    box.height > 0
  ) {
    const aspect = box.width / box.height;
    const scaleX = nextWidth / box.width;
    const scaleY = nextHeight / box.height;
    if (Math.abs(scaleX - 1) >= Math.abs(scaleY - 1)) {
      nextHeight = Math.max(minBoxSize, Math.round(nextWidth / aspect));
      if (isNorth) {
        top = bottom - nextHeight;
      }
    } else {
      nextWidth = Math.max(minBoxSize, Math.round(nextHeight * aspect));
      if (isWest) {
        left = right - nextWidth;
      }
    }
  }

  if (box.type === 'box') {
    return {
      ...box,
      x: left,
      y: top,
      width: nextWidth,
      height: nextHeight,
      ...(horizontal ? { autoWidth: false } : {}),
    };
  }
  return {
    ...box,
    x: left,
    y: top,
    width: nextWidth,
    height: nextHeight,
  };
}

export function handlePosition(
  box: ResizableObject,
  handle: ResizeHandle,
): Point {
  const x = handle.includes('w')
    ? box.x
    : handle.includes('e')
      ? box.x + box.width
      : box.x + box.width / 2;
  const y = handle.includes('n')
    ? box.y
    : handle.includes('s')
      ? box.y + box.height
      : box.y + box.height / 2;
  return { x, y };
}

export function hitTestHandle(
  box: ResizableObject,
  point: Point,
  radius: number,
): ResizeHandle | undefined {
  let best: ResizeHandle | undefined;
  let bestDistSq = Infinity;
  for (const handle of resizeHandles) {
    const pos = handlePosition(box, handle);
    const dx = point.x - pos.x;
    const dy = point.y - pos.y;
    if (Math.abs(dx) <= radius && Math.abs(dy) <= radius) {
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = handle;
      }
    }
  }
  return best;
}

function pointToSegmentDistance(
  point: Point,
  start: Point,
  end: Point,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }
  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSq,
    ),
  );
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function hitsPencil(
  object: PencilObject,
  point: Point,
  tolerance: number,
): boolean {
  const limit = Math.max(tolerance, object.width / 2 + tolerance * 0.5);
  const { points, x, y } = object;
  if (points.length === 0) {
    return false;
  }
  if (points.length === 1) {
    const only = points[0];
    return Math.hypot(point.x - (x + only.x), point.y - (y + only.y)) <= limit;
  }
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    if (
      pointToSegmentDistance(
        point,
        { x: x + prev.x, y: y + prev.y },
        { x: x + curr.x, y: y + curr.y },
      ) <= limit
    ) {
      return true;
    }
  }
  return false;
}

function hitsImage(
  object: ImageObject,
  point: Point,
  tolerance: number,
): boolean {
  return (
    point.x >= object.x - tolerance &&
    point.x <= object.x + object.width + tolerance &&
    point.y >= object.y - tolerance &&
    point.y <= object.y + object.height + tolerance
  );
}

function hitsBox(
  object: BoxObject,
  point: Point,
  tolerance: number,
  includeHollowInterior: boolean,
): boolean {
  const edgeLimit = Math.max(
    tolerance,
    object.borderWidth / 2 + tolerance * 0.5,
  );
  const withinOuter =
    point.x >= object.x - edgeLimit &&
    point.x <= object.x + object.width + edgeLimit &&
    point.y >= object.y - edgeLimit &&
    point.y <= object.y + object.height + edgeLimit;
  if (!withinOuter) {
    return false;
  }
  if (
    includeHollowInterior ||
    object.borderWidth === 0 ||
    object.text.trim().length > 0
  ) {
    return true;
  }
  const insideHole =
    point.x > object.x + edgeLimit &&
    point.x < object.x + object.width - edgeLimit &&
    point.y > object.y + edgeLimit &&
    point.y < object.y + object.height - edgeLimit;
  return !insideHole;
}

export function hitTestObject(
  objects: readonly PaintObject[],
  point: Point,
  tolerance: number,
  options?: { readonly includeHollowInterior?: boolean },
): PaintObject | undefined {
  const includeHollowInterior = options?.includeHollowInterior === true;
  for (let i = objects.length - 1; i >= 0; i -= 1) {
    const candidate = objects[i];
    const hit =
      candidate.type === 'pencil'
        ? hitsPencil(candidate, point, tolerance)
        : candidate.type === 'image'
          ? hitsImage(candidate, point, tolerance)
          : hitsBox(candidate, point, tolerance, includeHollowInterior);
    if (hit) {
      return candidate;
    }
  }
  return undefined;
}

export function duplicateObject(
  object: PaintObject,
  id: string,
  offset: number,
  imageSize?: Size,
): PaintObject {
  const bounds = objectBounds(object);
  let dx = offset;
  let dy = offset;
  if (imageSize !== undefined) {
    if (bounds.left + bounds.width + dx > imageSize.width) {
      dx = Math.max(
        Math.ceil(-bounds.left),
        Math.min(dx, Math.floor(imageSize.width - bounds.left - bounds.width)),
      );
    }
    if (bounds.top + bounds.height + dy > imageSize.height) {
      dy = Math.max(
        Math.ceil(-bounds.top),
        Math.min(dy, Math.floor(imageSize.height - bounds.top - bounds.height)),
      );
    }
  }
  return {
    ...moveObject(object, Math.round(dx), Math.round(dy)),
    id,
  };
}
