import type { Point, Size } from '../../../lib/shared/geometry';
import {
  byPixels,
  notchesOf,
  pageMode,
  wheelPixels,
} from '../../../lib/page/wheelTurns';
import type { GridBox } from './grid';

export interface Origin {
  readonly column: number;
  readonly row: number;
}

export interface PanWheel {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaMode: number;
  readonly wheelDeltaX?: number;
  readonly wheelDeltaY?: number;
}

const unpanned: Origin = { column: 0, row: 0 };

export function originOf(bounds: GridBox | undefined): Origin {
  return bounds === undefined
    ? unpanned
    : { column: bounds.column - 2, row: bounds.row - 1 };
}

export function dragged(
  start: Origin,
  from: Point,
  to: Point,
  cell: Size,
): Origin {
  return {
    column: start.column - (to.x - from.x) / cell.width,
    row: start.row - (to.y - from.y) / cell.height,
  };
}

export function snapped({ column, row }: Origin): Origin {
  return { column: Math.round(column), row: Math.round(row) };
}

export interface WheelMove {
  readonly by: Origin;
  readonly notched: boolean;
}

function axisMove(
  delta: number,
  wheelDelta: number | undefined,
  deltaMode: number,
  cell: number,
  view: number,
  perNotch: number,
): { readonly cells: number; readonly notched: boolean } {
  const notches = notchesOf({
    deltaY: delta,
    deltaMode,
    wheelDeltaY: wheelDelta ?? 0,
  });
  if (notches !== undefined) {
    return { cells: notches * perNotch, notched: true };
  }
  const cells =
    wheelPixels(delta, deltaMode, { row: cell, step: cell, page: view }) / cell;
  return byPixels(deltaMode)
    ? { cells, notched: false }
    : {
        cells: deltaMode === pageMode ? Math.round(cells) : cells,
        notched: true,
      };
}

export function wheelMove(
  wheel: PanWheel,
  cell: Size,
  view: Size,
  perNotch: number,
  across: boolean,
): WheelMove {
  const columns = axisMove(
    across ? wheel.deltaX || wheel.deltaY : wheel.deltaX,
    across ? wheel.wheelDeltaX || wheel.wheelDeltaY : wheel.wheelDeltaX,
    wheel.deltaMode,
    cell.width,
    view.width,
    perNotch,
  );
  const rows = across
    ? { cells: 0, notched: false }
    : axisMove(
        wheel.deltaY,
        wheel.wheelDeltaY,
        wheel.deltaMode,
        cell.height,
        view.height,
        perNotch,
      );
  return {
    by: { column: columns.cells || 0, row: rows.cells || 0 },
    notched: columns.notched || rows.notched,
  };
}

export function zoomedOrigin(
  origin: Origin,
  at: Point,
  before: Size,
  after: Size,
): Origin {
  return {
    column: Math.round(
      origin.column + at.x / before.width - at.x / after.width,
    ),
    row: Math.round(origin.row + at.y / before.height - at.y / after.height),
  };
}
