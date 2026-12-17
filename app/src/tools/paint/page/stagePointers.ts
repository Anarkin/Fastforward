import { followDrag } from '../../../lib/page/followDrag';
import type { Box, Point, Size } from '../../../lib/shared/geometry';
import { clicked, released, type Click } from '../../../lib/shared/keymap';
import {
  hitTestObject,
  isResizableObject,
  moveObject,
  normalizeRect,
  resizeBox,
  samePaintBox,
  type BoxObject,
  type PaintObject,
  type PaintToolKind,
  type PencilObject,
  type ResizeHandle,
} from '../shared/objects';
import type {
  PaintFillPrefs,
  PaintStrokePrefs,
  PaintTextPrefs,
} from '../shared/prefs';
import { placedFill, type DrawnApart } from './fillPlacing';
import { floodFill } from './floodFill';
import { paintKeymap } from './keymap';
import { fitBoxSize, resolveFontSpec } from './render';
import type { ObjectDrag } from './state';
import { createPaintObjectId } from './store';

const objectHitCssPx = 7;
const textDragThresholdCssPx = 4;
const minTextDragWidthPx = 20;
const minAutoTextWidthPx = 24;

export type StageCursor = '' | 'grab' | 'grabbing';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export interface StagePointerContext {
  readonly tab: string;
  readonly size: Size | undefined;
  readonly tool: PaintToolKind;
  readonly text: PaintTextPrefs;
  readonly pencil: PaintStrokePrefs;
  readonly rectangle: PaintStrokePrefs;
  readonly fill: PaintFillPrefs;
  readonly objects: readonly PaintObject[];
  readonly currentObjects: () => readonly PaintObject[];
  readonly selectedObject: PaintObject | undefined;
  readonly editingTextId: string | undefined;
  readonly stageElement: () => HTMLDivElement | null;
  readonly canvasElement: () => HTMLCanvasElement | null;
  readonly drawnScene: () => Uint8ClampedArray | undefined;
  readonly drawnApart: DrawnApart;
  readonly setHoverCursor: (cursor: StageCursor) => void;
  readonly setDraft: (draft: PaintObject | undefined) => void;
  readonly setTextDraftRect: (rect: Box | undefined) => void;
  readonly selectObject: (id: string | undefined) => void;
  readonly beginEditText: (id: string) => void;
  readonly endEditText: () => void;
  readonly addObject: (
    object: PaintObject,
    options?: { readonly editText?: boolean; readonly tab?: string },
  ) => void;
  readonly dragObject: (tab: string, id: string) => ObjectDrag;
  readonly commitFromBase: (
    baseObjects: readonly PaintObject[],
    nextObjects: readonly PaintObject[],
    options?: {
      readonly selectedId?: string | undefined;
      readonly editingTextId?: string | undefined;
      readonly tab?: string;
    },
  ) => void;
  readonly onFocusSurface: () => void;
}

export function toImagePoint(
  canvas: HTMLCanvasElement | null,
  size: Size | undefined,
  clientX: number,
  clientY: number,
  bounded = false,
): Point | undefined {
  if (canvas === null || size === undefined) {
    return undefined;
  }
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return undefined;
  }
  const rawX = ((clientX - rect.left) / rect.width) * size.width;
  const rawY = ((clientY - rect.top) / rect.height) * size.height;
  return bounded
    ? { x: clamp(rawX, 0, size.width), y: clamp(rawY, 0, size.height) }
    : { x: rawX, y: rawY };
}

function imageTolerance(
  canvas: HTMLCanvasElement | null,
  size: Size | undefined,
  cssPx: number,
): number {
  if (canvas === null || size === undefined) {
    return cssPx;
  }
  const rect = canvas.getBoundingClientRect();
  return rect.width > 0 ? (cssPx * size.width) / rect.width : cssPx;
}

export function handleStagePointerMove(
  event: React.PointerEvent<HTMLDivElement>,
  ctx: StagePointerContext,
): void {
  if (!released(event) || ctx.editingTextId !== undefined) {
    return;
  }
  const point = toImagePoint(
    ctx.canvasElement(),
    ctx.size,
    event.clientX,
    event.clientY,
  );
  if (point === undefined) {
    ctx.setHoverCursor('');
    return;
  }
  if (ctx.tool === 'select') {
    const hit = hitTestObject(
      ctx.objects,
      point,
      imageTolerance(ctx.canvasElement(), ctx.size, objectHitCssPx),
    );
    ctx.setHoverCursor(hit !== undefined ? 'grab' : '');
    return;
  }
  ctx.setHoverCursor('');
}

export function handleStageDoubleClick(
  event: React.MouseEvent<HTMLDivElement>,
  ctx: StagePointerContext,
): void {
  if (ctx.size === undefined || ctx.editingTextId !== undefined) {
    return;
  }
  if (
    event.target instanceof Element &&
    event.target.closest('.paint-text-input') !== null
  ) {
    return;
  }
  if (ctx.tool !== 'select' && ctx.tool !== 'rectangle') {
    return;
  }
  const rawPoint = toImagePoint(
    ctx.canvasElement(),
    ctx.size,
    event.clientX,
    event.clientY,
  );
  if (rawPoint === undefined) {
    return;
  }
  const hit = hitTestObject(
    ctx.objects,
    rawPoint,
    imageTolerance(ctx.canvasElement(), ctx.size, objectHitCssPx),
    { includeHollowInterior: true },
  );
  if (hit?.type === 'box') {
    event.preventDefault();
    event.stopPropagation();
    ctx.beginEditText(hit.id);
  }
}

function fillAt(ctx: StagePointerContext, size: Size, point: Point): void {
  const data = ctx.drawnScene();
  const flood =
    data === undefined
      ? undefined
      : floodFill(
          { ...size, data },
          {
            x: Math.min(size.width - 1, Math.floor(point.x)),
            y: Math.min(size.height - 1, Math.floor(point.y)),
          },
          ctx.fill.color,
        );
  if (flood === undefined) {
    return;
  }
  const before = ctx.currentObjects();
  const { index, area } = placedFill(flood, before, ctx.drawnApart);
  const filled: PaintObject = {
    id: createPaintObjectId(),
    type: 'fill',
    color: ctx.fill.color,
    ...area,
  };
  const after = before.toSpliced(index, 0, filled);
  ctx.commitFromBase(before, after, { selectedId: filled.id, tab: ctx.tab });
}

export interface ResizeDownEvent extends Click {
  readonly clientX: number;
  readonly clientY: number;
  readonly pointerId: number;
  readonly currentTarget: HTMLElement;
  preventDefault(): void;
  stopPropagation(): void;
}

export function handleObjectResizeDown(
  event: ResizeDownEvent,
  handle: ResizeHandle,
  ctx: StagePointerContext,
): void {
  const pointAt = (clientX: number, clientY: number) =>
    toImagePoint(ctx.canvasElement(), ctx.size, clientX, clientY);
  const start = pointAt(event.clientX, event.clientY);
  const startObject = ctx.selectedObject;
  if (
    clicked(paintKeymap.act, event) === undefined ||
    start === undefined ||
    !isResizableObject(startObject)
  ) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  ctx.onFocusSurface();
  const grip = event.currentTarget;
  grip.setPointerCapture(event.pointerId);
  const drag = ctx.dragObject(ctx.tab, startObject.id);
  const vertical = handle.includes('n') || handle.includes('s');
  const isNorth = handle.includes('n');
  const preserveAspect = startObject.type === 'image';
  let moved = false;
  followDrag<PointerEvent>(
    grip,
    (move) => {
      const current = pointAt(move.clientX, move.clientY);
      if (current === undefined) {
        return;
      }
      const dx = Math.round(current.x - start.x);
      const dy = Math.round(current.y - start.y);
      if (dx === 0 && dy === 0 && !moved) {
        return;
      }
      moved = true;
      let next =
        dx === 0 && dy === 0
          ? startObject
          : resizeBox(startObject, handle, dx, dy, { preserveAspect });
      if (
        next !== startObject &&
        next.type === 'box' &&
        next.borderWidth === 0 &&
        next.text.length > 0
      ) {
        const fitted = fitBoxSize(next);
        const nextHeight = vertical
          ? Math.max(next.height, fitted.height)
          : fitted.height;
        next = {
          ...next,
          height: nextHeight,
          ...(isNorth && {
            y: startObject.y + startObject.height - nextHeight,
          }),
        };
        if (samePaintBox(next, startObject)) {
          next = startObject;
        }
      }
      drag.move(next);
    },
    drag.end,
  );
}

export function handleStagePointerDown(
  event: React.PointerEvent<HTMLDivElement>,
  ctx: StagePointerContext,
): void {
  const pointAt = (clientX: number, clientY: number, bounded = false) =>
    toImagePoint(ctx.canvasElement(), ctx.size, clientX, clientY, bounded);
  const tolerance = (cssPx: number) =>
    imageTolerance(ctx.canvasElement(), ctx.size, cssPx);
  if (clicked(paintKeymap.act, event) === undefined || ctx.size === undefined) {
    return;
  }
  if (
    event.target instanceof Element &&
    event.target.closest('.paint-text-input') !== null
  ) {
    return;
  }
  if (ctx.editingTextId !== undefined) {
    event.preventDefault();
    event.stopPropagation();
    ctx.endEditText();
    ctx.selectObject(undefined);
    ctx.onFocusSurface();
    return;
  }
  const stage = ctx.stageElement();
  const rawStart = pointAt(event.clientX, event.clientY);
  const start = pointAt(event.clientX, event.clientY, ctx.tool !== 'select');
  if (stage === null || rawStart === undefined || start === undefined) {
    return;
  }
  const dragTab = ctx.tab;

  if (ctx.tool === 'select') {
    const hit = hitTestObject(ctx.objects, rawStart, tolerance(objectHitCssPx));
    if (hit === undefined) {
      ctx.selectObject(undefined);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    ctx.onFocusSurface();
    ctx.selectObject(hit.id);
    stage.setPointerCapture(event.pointerId);
    const drag = ctx.dragObject(dragTab, hit.id);
    let moved = false;
    ctx.setHoverCursor('grabbing');
    followDrag<PointerEvent>(
      stage,
      (move) => {
        const current = pointAt(move.clientX, move.clientY);
        if (current === undefined) {
          return;
        }
        const dx = Math.round(current.x - rawStart.x);
        const dy = Math.round(current.y - rawStart.y);
        if (dx !== 0 || dy !== 0 || moved) {
          moved = true;
          drag.move(dx === 0 && dy === 0 ? hit : moveObject(hit, dx, dy));
        }
      },
      () => {
        ctx.setHoverCursor('');
        drag.end();
      },
    );
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  ctx.onFocusSurface();

  if (ctx.tool === 'fill') {
    fillAt(ctx, ctx.size, start);
    return;
  }

  stage.setPointerCapture(event.pointerId);

  if (ctx.tool === 'pencil') {
    const originX = Math.round(start.x);
    const originY = Math.round(start.y);
    const id = createPaintObjectId();
    let points: Point[] = [{ x: 0, y: 0 }];
    const buildStroke = (): PencilObject => ({
      id,
      type: 'pencil',
      color: ctx.pencil.color,
      width: ctx.pencil.strokeWidth,
      x: originX,
      y: originY,
      points,
    });
    ctx.setDraft(buildStroke());
    followDrag<PointerEvent>(
      stage,
      (move) => {
        const current = pointAt(move.clientX, move.clientY, true);
        if (current === undefined) {
          return;
        }
        const px = Math.round(current.x) - originX;
        const py = Math.round(current.y) - originY;
        const prev = points[points.length - 1];
        if (prev.x === px && prev.y === py) {
          return;
        }
        points = [...points, { x: px, y: py }];
        ctx.setDraft(buildStroke());
      },
      () => {
        const finalStroke = buildStroke();
        ctx.setDraft(undefined);
        ctx.addObject(finalStroke, { tab: dragTab });
      },
    );
    return;
  }

  if (ctx.tool === 'rectangle') {
    const id = createPaintObjectId();
    const anchor = { x: Math.round(start.x), y: Math.round(start.y) };
    let currentBox: BoxObject | undefined;
    followDrag<PointerEvent>(
      stage,
      (move) => {
        const current = pointAt(move.clientX, move.clientY, true);
        if (current === undefined) {
          return;
        }
        const rect = normalizeRect(anchor, {
          x: Math.round(current.x),
          y: Math.round(current.y),
        });
        if (rect.width < 2 && rect.height < 2) {
          currentBox = undefined;
          ctx.setDraft(undefined);
          return;
        }
        currentBox = {
          id,
          type: 'box',
          color: ctx.rectangle.color,
          borderWidth: ctx.rectangle.strokeWidth,
          x: rect.left,
          y: rect.top,
          width: Math.max(1, rect.width),
          height: Math.max(1, rect.height),
          text: '',
          font: ctx.text.font,
          fontSizeEm: ctx.text.fontSizeEm,
        };
        ctx.setDraft(currentBox);
      },
      () => {
        ctx.setDraft(undefined);
        if (currentBox !== undefined) {
          ctx.addObject(currentBox, { tab: dragTab });
        } else {
          ctx.selectObject(undefined);
        }
      },
    );
    return;
  }

  const hadSelection = ctx.selectedObject !== undefined;
  const startClientX = event.clientX;
  const startClientY = event.clientY;
  const anchor = { x: Math.round(start.x), y: Math.round(start.y) };
  let draggedRect: Box | undefined;
  followDrag<PointerEvent>(
    stage,
    (move) => {
      if (
        Math.hypot(move.clientX - startClientX, move.clientY - startClientY) <=
        textDragThresholdCssPx
      ) {
        return;
      }
      const current = pointAt(move.clientX, move.clientY, true);
      if (current === undefined) {
        return;
      }
      draggedRect = normalizeRect(anchor, {
        x: Math.round(current.x),
        y: Math.round(current.y),
      });
      ctx.setTextDraftRect(draggedRect);
    },
    () => {
      ctx.setTextDraftRect(undefined);
      if (hadSelection && draggedRect === undefined) {
        ctx.selectObject(undefined);
        return;
      }
      const spec = resolveFontSpec(ctx.text.font, ctx.text.fontSizeEm);
      const fixedRect =
        draggedRect !== undefined && draggedRect.width >= minTextDragWidthPx
          ? draggedRect
          : undefined;
      const box: BoxObject = {
        id: createPaintObjectId(),
        type: 'box',
        color: ctx.text.color,
        borderWidth: 0,
        x: fixedRect !== undefined ? fixedRect.left : anchor.x,
        y: fixedRect !== undefined ? fixedRect.top : anchor.y,
        width:
          fixedRect !== undefined
            ? Math.max(minAutoTextWidthPx, fixedRect.width)
            : minAutoTextWidthPx,
        height:
          fixedRect !== undefined
            ? Math.max(spec.lineHeightPx, fixedRect.height)
            : spec.lineHeightPx,
        text: '',
        font: ctx.text.font,
        fontSizeEm: ctx.text.fontSizeEm,
        autoWidth: fixedRect === undefined,
      };
      ctx.addObject(box, { editText: true, tab: dragTab });
    },
  );
}
