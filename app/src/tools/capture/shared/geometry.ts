import type { Box, Point, Size } from '../../../lib/shared/geometry';

const captureDragThreshold = 4;
const popupGap = 6;
const popupEdgeMargin = 4;

export interface PixelCrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function boxFromPoints(
  anchor: Point,
  current: Point,
  display: Size,
): Box {
  const x1 = clamp(anchor.x, 0, display.width);
  const y1 = clamp(anchor.y, 0, display.height);
  const x2 = clamp(current.x, 0, display.width);
  const y2 = clamp(current.y, 0, display.height);
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  return {
    left,
    top,
    width: Math.max(1, Math.min(display.width - left, Math.abs(x2 - x1))),
    height: Math.max(1, Math.min(display.height - top, Math.abs(y2 - y1))),
  };
}

export function isClickSelection(anchor: Point, current: Point): boolean {
  return (
    Math.hypot(current.x - anchor.x, current.y - anchor.y) <
    captureDragThreshold
  );
}

export function selectionFromPointer(
  anchor: Point,
  current: Point,
  display: Size,
): Box {
  if (isClickSelection(anchor, current)) {
    return {
      left: 0,
      top: 0,
      width: Math.max(1, display.width),
      height: Math.max(1, display.height),
    };
  }
  return boxFromPoints(anchor, current, display);
}

export function validClientScreenBox(
  clientScreen: Box | undefined,
  monitorScreen: Box,
  wayland: boolean,
): Box {
  if (
    wayland ||
    clientScreen === undefined ||
    clientScreen.width <= 0 ||
    clientScreen.height <= 0
  ) {
    return monitorScreen;
  }
  const intersects =
    clientScreen.left < monitorScreen.left + monitorScreen.width &&
    clientScreen.left + clientScreen.width > monitorScreen.left &&
    clientScreen.top < monitorScreen.top + monitorScreen.height &&
    clientScreen.top + clientScreen.height > monitorScreen.top;
  return intersects ? clientScreen : monitorScreen;
}

export function mappedPhysicalCrop(
  selection: Box,
  viewport: Size,
  clientScreen: Box,
  monitorScreen: Box,
  frameSize: Size,
): PixelCrop {
  const maxWidth = Math.max(1, Math.floor(frameSize.width));
  const maxHeight = Math.max(1, Math.floor(frameSize.height));
  const vpWidth = Math.max(1, viewport.width);
  const vpHeight = Math.max(1, viewport.height);
  const monWidth = Math.max(1, monitorScreen.width);
  const monHeight = Math.max(1, monitorScreen.height);

  const clientScaleX = clientScreen.width / vpWidth;
  const clientScaleY = clientScreen.height / vpHeight;
  const frameScaleX = maxWidth / monWidth;
  const frameScaleY = maxHeight / monHeight;

  const offsetX = clientScreen.left - monitorScreen.left;
  const offsetY = clientScreen.top - monitorScreen.top;

  const rawLeft = (offsetX + selection.left * clientScaleX) * frameScaleX;
  const rawTop = (offsetY + selection.top * clientScaleY) * frameScaleY;
  const rawRight =
    (offsetX + (selection.left + selection.width) * clientScaleX) * frameScaleX;
  const rawBottom =
    (offsetY + (selection.top + selection.height) * clientScaleY) * frameScaleY;

  const x = clamp(Math.round(rawLeft), 0, maxWidth - 1);
  const y = clamp(Math.round(rawTop), 0, maxHeight - 1);
  const right = clamp(Math.round(rawRight), x + 1, maxWidth);
  const bottom = clamp(Math.round(rawBottom), y + 1, maxHeight);
  return {
    x,
    y,
    width: right - x,
    height: bottom - y,
  };
}

export function evenVideoCropFromViewport(
  selection: Box,
  viewport: Size,
  frameSize: Size,
  clientScreen?: Box,
  monitorScreen?: Box,
): PixelCrop {
  const maxWidth = Math.max(2, Math.floor(frameSize.width) & ~1);
  const maxHeight = Math.max(2, Math.floor(frameSize.height) & ~1);
  const fullBox = {
    left: 0,
    top: 0,
    width: maxWidth,
    height: maxHeight,
  };
  const raw = mappedPhysicalCrop(
    selection,
    viewport,
    clientScreen ?? fullBox,
    monitorScreen ?? fullBox,
    {
      width: maxWidth,
      height: maxHeight,
    },
  );
  const x = clamp(raw.x & ~1, 0, maxWidth - 2);
  const y = clamp(raw.y & ~1, 0, maxHeight - 2);
  const width = clamp(Math.max(2, (raw.width + 1) & ~1), 2, maxWidth - x);
  const height = clamp(Math.max(2, (raw.height + 1) & ~1), 2, maxHeight - y);
  return {
    x,
    y,
    width: width & ~1 || 2,
    height: height & ~1 || 2,
  };
}

export function popupPlacement(
  selection: Box,
  popup: Size,
  viewport: Size,
  cursorAt?: Point,
): Point {
  if (cursorAt !== undefined) {
    const x =
      cursorAt.x + popup.width > viewport.width
        ? Math.max(0, cursorAt.x - popup.width)
        : Math.max(0, cursorAt.x);
    const y =
      cursorAt.y + popup.height <= viewport.height
        ? Math.max(0, cursorAt.y)
        : cursorAt.y - popup.height >= 0
          ? cursorAt.y - popup.height
          : 0;
    return { x, y };
  }
  const maxLeft = Math.max(
    popupEdgeMargin,
    viewport.width - popup.width - popupEdgeMargin,
  );
  const preferredLeft = selection.left + selection.width - popup.width;
  const left = clamp(preferredLeft, popupEdgeMargin, maxLeft);

  const below = selection.top + selection.height + popupGap;
  if (below + popup.height + popupEdgeMargin <= viewport.height) {
    return { x: left, y: below };
  }
  const above = selection.top - popup.height - popupGap;
  if (above >= popupEdgeMargin) {
    return { x: left, y: above };
  }
  const maxTop = Math.max(
    popupEdgeMargin,
    viewport.height - popup.height - popupEdgeMargin,
  );
  return { x: left, y: maxTop };
}

export function sizeTipPlacement(
  selection: Box,
  tip: Size,
  viewport: Size,
): Point {
  const maxLeft = Math.max(
    popupEdgeMargin,
    viewport.width - tip.width - popupEdgeMargin,
  );
  const maxTop = Math.max(
    popupEdgeMargin,
    viewport.height - tip.height - popupEdgeMargin,
  );
  const above = selection.top - tip.height - popupGap;
  if (above >= popupEdgeMargin) {
    return {
      x: clamp(selection.left, popupEdgeMargin, maxLeft),
      y: above,
    };
  }
  const below = selection.top + selection.height + popupGap;
  if (
    selection.height < tip.height + popupEdgeMargin * 3 &&
    below + tip.height + popupEdgeMargin <= viewport.height
  ) {
    return {
      x: clamp(selection.left, popupEdgeMargin, maxLeft),
      y: below,
    };
  }
  return {
    x: clamp(selection.left + popupEdgeMargin, popupEdgeMargin, maxLeft),
    y: clamp(selection.top + popupEdgeMargin, popupEdgeMargin, maxTop),
  };
}
