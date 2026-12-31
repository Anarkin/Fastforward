import type { Box, Point, Size } from '../../../lib/shared/geometry';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import {
  count,
  filtered,
  flag,
  list,
  oneOf,
  optional,
  record,
  tagged,
  text,
  typed,
  type Schema,
} from '../../../lib/shared/schema';
import { fills, validFillRuns, type FilledArea } from './fillRuns';
import { isPaintColor } from './palette';

export type PaintToolKind = 'select' | 'text' | 'pencil' | 'rectangle' | 'fill';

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

export interface FillObject extends FilledArea {
  readonly id: string;
  readonly type: 'fill';
  readonly color: string;
}

export type ResizableObject = BoxObject | ImageObject;

export type PaintObject = PencilObject | BoxObject | ImageObject | FillObject;

const maxCoord = 100_000;
const maxObjects = 2_000;
const maxPencilPoints = 50_000;
const maxTotalPencilPoints = 100_000;
const maxTextLength = 32_768;
const maxTotalTextLength = 262_144;
const maxTotalRunBytes = 64 * 1024 * 1024;
const minBoxSize = 4;

const coordSchema = count({ min: -maxCoord, max: maxCoord });
const pointSchema = record({ x: coordSchema, y: coordSchema });
const colorSchema = filtered(text({ max: 16 }), isPaintColor);
const fontSchema = oneOf(['sans', 'mono'] as const);
const assetIdSchema = filtered(text({ max: 64 }), (id) => id.length > 0);
const fillRunsSchema: Schema<Uint8Array> = {
  decode: (value) => {
    if (
      !(value instanceof Uint8Array) ||
      value.byteLength === 0 ||
      value.byteLength > maxTotalRunBytes
    ) {
      return undefined;
    }
    return value.byteOffset === 0 &&
      value.byteLength === value.buffer.byteLength
      ? value
      : new Uint8Array(value);
  },
  encode: () => undefined,
};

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
  typed('fill', {
    id: text({ max: 64 }),
    color: colorSchema,
    x: coordSchema,
    y: coordSchema,
    width: count({ min: 1, max: maxCoord, integer: true }),
    height: count({ min: 1, max: maxCoord, integer: true }),
    runs: fillRunsSchema,
  }),
);

const withinCoords = (...values: readonly number[]): boolean =>
  values.every((value) => value >= -maxCoord && value <= maxCoord);

const rawRunsLength = (item: unknown): number | undefined => {
  if (!isRecord(item) || ownPropertyOf(item, 'type') !== 'fill') {
    return 0;
  }
  const runs = ownPropertyOf(item, 'runs');
  return runs instanceof Uint8Array &&
    runs.byteLength > 0 &&
    runs.byteLength <= maxTotalRunBytes
    ? runs.byteLength
    : undefined;
};

export function withinObjectLimits(objects: readonly PaintObject[]): boolean {
  if (objects.length > maxObjects) {
    return false;
  }
  let totalPoints = 0;
  let totalText = 0;
  let totalRunBytes = 0;
  for (const object of objects) {
    if (!withinCoords(object.x, object.y)) {
      return false;
    }
    if (object.type === 'pencil') {
      if (object.points.length > maxPencilPoints) {
        return false;
      }
      totalPoints += object.points.length;
      if (totalPoints > maxTotalPencilPoints) {
        return false;
      }
    } else {
      if (!withinCoords(object.width, object.height)) {
        return false;
      }
      if (object.type === 'box') {
        if (object.text.length > maxTextLength) {
          return false;
        }
        totalText += object.text.length;
        if (totalText > maxTotalTextLength) {
          return false;
        }
      } else if (object.type === 'fill') {
        if (object.runs.byteLength === 0) {
          return false;
        }
        totalRunBytes += object.runs.byteLength;
        if (totalRunBytes > maxTotalRunBytes) {
          return false;
        }
      }
    }
  }
  return objects.every(
    (object) =>
      object.type !== 'fill' ||
      validFillRuns(object.width, object.height, object.runs),
  );
}

export const paintObjectsSchema: Schema<readonly PaintObject[]> = {
  decode: (value) => {
    if (!Array.isArray(value) || value.length > maxObjects) {
      return undefined;
    }
    let totalRunBytes = 0;
    for (const item of value) {
      const runsBytes = rawRunsLength(item);
      if (runsBytes === undefined) {
        return undefined;
      }
      totalRunBytes += runsBytes;
      if (totalRunBytes > maxTotalRunBytes) {
        return undefined;
      }
    }
    const decoded: PaintObject[] = [];
    let totalPoints = 0;
    let totalText = 0;
    for (const item of value) {
      const object = paintObjectDecoder.decode(item);
      if (object === undefined) {
        return undefined;
      }
      if (object.type === 'pencil') {
        totalPoints += object.points.length;
        if (totalPoints > maxTotalPencilPoints) {
          return undefined;
        }
      } else if (object.type === 'box') {
        totalText += object.text.length;
        if (totalText > maxTotalTextLength) {
          return undefined;
        }
      }
      decoded.push(object);
    }
    return withinObjectLimits(decoded) ? decoded : undefined;
  },
  encode: () => undefined,
};

export function isResizableObject(
  object: PaintObject | undefined,
): object is ResizableObject {
  return object?.type === 'box' || object?.type === 'image';
}

export function boxTextPadding(borderWidth: number): number {
  return borderWidth > 0 ? Math.ceil(borderWidth / 2) + 6 : 0;
}

export function strokeOffset(width: number): number {
  return width % 2 === 1 ? 0.5 : 0;
}

export function objectBounds(object: PaintObject): Box {
  if (object.type === 'box') {
    const pad = object.borderWidth / 2;
    const offset = strokeOffset(object.borderWidth);
    return {
      left: object.x + offset - pad,
      top: object.y + offset - pad,
      width: Math.max(1, object.width + pad * 2),
      height: Math.max(1, object.height + pad * 2),
    };
  }
  if (object.type === 'image' || object.type === 'fill') {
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

  if (
    left === box.x &&
    top === box.y &&
    nextWidth === box.width &&
    nextHeight === box.height
  ) {
    return box;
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

export function samePaintBox(a: PaintObject, b: PaintObject): boolean {
  if (a === b) {
    return true;
  }
  return (
    a.type === 'box' &&
    b.type === 'box' &&
    a.id === b.id &&
    a.color === b.color &&
    a.borderWidth === b.borderWidth &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.text === b.text &&
    a.font === b.font &&
    a.fontSizeEm === b.fontSizeEm &&
    a.autoWidth === b.autoWidth
  );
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

function withinBox(object: BoxObject, point: Point, margin: number): boolean {
  return (
    point.x >= object.x - margin &&
    point.x <= object.x + object.width + margin &&
    point.y >= object.y - margin &&
    point.y <= object.y + object.height + margin
  );
}

function hitsBorder(object: BoxObject, point: Point, limit: number): boolean {
  const insideHole =
    point.x > object.x + limit &&
    point.x < object.x + object.width - limit &&
    point.y > object.y + limit &&
    point.y < object.y + object.height - limit;
  return withinBox(object, point, limit) && !insideHole;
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
  const solid =
    includeHollowInterior ||
    object.borderWidth === 0 ||
    object.text.trim().length > 0;
  return solid
    ? withinBox(object, point, edgeLimit)
    : hitsBorder(object, point, edgeLimit);
}

function hitsObject(
  object: PaintObject,
  point: Point,
  tolerance: number,
  includeHollowInterior: boolean,
): boolean {
  switch (object.type) {
    case 'pencil':
      return hitsPencil(object, point, tolerance);
    case 'image':
      return hitsImage(object, point, tolerance);
    case 'box':
      return hitsBox(object, point, tolerance, includeHollowInterior);
    case 'fill':
      return fills(object, point);
    default:
      return object satisfies never;
  }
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
    if (hitsObject(candidate, point, tolerance, includeHollowInterior)) {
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
