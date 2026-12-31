import type { Box, Point, Size } from '../../../lib/shared/geometry';
import type { SizerUnit } from './settings';

export interface WindowMetrics {
  readonly physical: Size;
  readonly logical: Size;
  readonly scaleFactor: number;
}

const floatingMargin = 8;

function normalizedScale(scaleFactor: number): number {
  return Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
}

export function isScaled(scaleFactor: number): boolean {
  return Math.abs(normalizedScale(scaleFactor) - 1) >= 0.005;
}

export function scalePercent(scaleFactor: number): number {
  return Math.round(normalizedScale(scaleFactor) * 100);
}

export function metricsFromPhysical(
  physical: Size,
  scaleFactor: number,
): WindowMetrics {
  const scale = normalizedScale(scaleFactor);
  const width = Math.max(1, Math.round(physical.width));
  const height = Math.max(1, Math.round(physical.height));
  return {
    physical: { width, height },
    logical: {
      width: Math.max(1, Math.round(width / scale)),
      height: Math.max(1, Math.round(height / scale)),
    },
    scaleFactor: scale,
  };
}

export function metricsFromLogical(
  logical: Size,
  scaleFactor: number,
): WindowMetrics {
  const scale = normalizedScale(scaleFactor);
  const width = Math.max(1, Math.round(logical.width));
  const height = Math.max(1, Math.round(logical.height));
  return {
    physical: {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    },
    logical: { width, height },
    scaleFactor: scale,
  };
}

export function presetTargetMetrics(
  preset: Size,
  unit: SizerUnit,
  scaleFactor: number,
): WindowMetrics {
  return unit === 'logical'
    ? metricsFromLogical(preset, scaleFactor)
    : metricsFromPhysical(preset, scaleFactor);
}

function sameBox(one: Box, other: Box): boolean {
  return (
    one.left === other.left &&
    one.top === other.top &&
    one.width === other.width &&
    one.height === other.height
  );
}

export function restoredResizeTarget(
  initial: {
    readonly visible: Point;
    readonly monitor: Box;
    readonly workArea: Box;
  },
  current: {
    readonly visible: Point;
    readonly monitor: Box;
    readonly workArea: Box;
  },
  wasRestored: boolean,
): { readonly origin: Point; readonly workArea: Box } {
  return wasRestored && !sameBox(current.monitor, initial.monitor)
    ? { origin: initial.visible, workArea: initial.workArea }
    : { origin: current.visible, workArea: current.workArea };
}

export function clampedWindowOrigin(
  currentOrigin: Point,
  targetSize: Size,
  workArea: Box,
): Point {
  const maxX = workArea.left + Math.max(0, workArea.width - targetSize.width);
  const maxY = workArea.top + Math.max(0, workArea.height - targetSize.height);
  return {
    x: Math.max(workArea.left, Math.min(Math.round(currentOrigin.x), maxX)),
    y: Math.max(workArea.top, Math.min(Math.round(currentOrigin.y), maxY)),
  };
}

export function popupWindowBounds(
  anchor: Point,
  popupSize: Size,
  workArea: Box,
): Box {
  const maxWidth = Math.max(1, workArea.width - floatingMargin * 2);
  const maxHeight = Math.max(1, workArea.height - floatingMargin * 2);
  const width = Math.max(1, Math.min(Math.round(popupSize.width), maxWidth));
  const height = Math.max(1, Math.min(Math.round(popupSize.height), maxHeight));
  const minLeft = workArea.left + floatingMargin;
  const minTop = workArea.top + floatingMargin;
  const maxLeft = Math.max(
    minLeft,
    workArea.left + workArea.width - width - floatingMargin,
  );
  const maxTop = Math.max(
    minTop,
    workArea.top + workArea.height - height - floatingMargin,
  );
  return {
    left: Math.max(minLeft, Math.min(Math.round(anchor.x), maxLeft)),
    top: Math.max(minTop, Math.min(Math.round(anchor.y), maxTop)),
    width,
    height,
  };
}

export function pillWindowBounds(
  windowBox: Box,
  pillSize: Size,
  workArea: Box,
): Box {
  const width = Math.max(1, Math.round(pillSize.width));
  const height = Math.max(1, Math.round(pillSize.height));
  const centerX = windowBox.left + Math.round((windowBox.width - width) / 2);
  const centerY = windowBox.top + Math.round((windowBox.height - height) / 2);
  const minLeft = workArea.left + floatingMargin;
  const minTop = workArea.top + floatingMargin;
  const maxLeft = Math.max(
    minLeft,
    workArea.left + workArea.width - width - floatingMargin,
  );
  const maxTop = Math.max(
    minTop,
    workArea.top + workArea.height - height - floatingMargin,
  );
  return {
    left: Math.max(minLeft, Math.min(centerX, maxLeft)),
    top: Math.max(minTop, Math.min(centerY, maxTop)),
    width,
    height,
  };
}
