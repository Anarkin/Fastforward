import type { NodeFile } from '../shared/protocol';
import type { NodeColors } from './nodeColors';
import type { CellTable } from '../../../lib/page/cellTable';
import type { Board } from '../shared/board';
import type { Gesture, Preview, Way } from './gestures';
import type { Sides } from './hits';
import { boundsOf } from './boardScreen';
import { originOf, type Origin } from './pan';
import { ghostId, placedSizes, previewed } from './placing';
import type { Cell } from './routes';
import type { RowMarks } from './finds';
import type { Placing, Typing } from './state';
import type { BoardSurface, Drawn } from './surface';
import { markAt } from './wiring';

export interface Pressing {
  readonly pointer: number;
  readonly gesture: Gesture;
  readonly way: Way;
}

interface Painted {
  readonly board: Board;
  readonly table: CellTable;
  readonly origin: Origin | undefined;
  readonly selected: readonly string[];
  readonly placing: Placing | undefined;
  readonly preview: Preview | undefined;
  readonly ghostAt: Cell | undefined;
  readonly unit: Drawn['unit'] | undefined;
  readonly typing: Typing | undefined;
  readonly hover: Cell | undefined;
  readonly whitespace: boolean;
  readonly showGrid: boolean;
  readonly colors?: NodeColors | undefined;
  readonly titles?: ReadonlyMap<string, string> | undefined;
  readonly files?: Readonly<Record<string, NodeFile>> | undefined;
  readonly scrolls?: ReadonlyMap<string, number> | undefined;
  readonly sought?: string | undefined;
  readonly findMarks?: ((id: string) => RowMarks | undefined) | undefined;
}

const noBoxes = new Map();

export function paint(
  surface: BoardSurface | undefined,
  {
    board,
    table,
    origin,
    selected,
    placing,
    preview,
    ghostAt,
    unit,
    typing,
    hover,
    whitespace,
    showGrid,
    colors,
    titles,
    files,
    scrolls,
    sought,
    findMarks,
  }: Painted,
): Drawn | undefined {
  const ghost =
    placing === undefined || ghostAt === undefined
      ? undefined
      : { type: placing, box: { ...ghostAt, ...placedSizes[placing] } };
  const wire = preview?.wire ?? preview?.reroute;
  const shown =
    unit !== undefined && (preview !== undefined || ghost !== undefined)
      ? previewed(board, unit, preview?.boxes ?? noBoxes, ghost, wire)
      : board;
  const mark =
    unit === undefined || hover === undefined
      ? undefined
      : markAt(board, unit, hover);
  const homeOrigin =
    origin ??
    (unit === undefined ? undefined : originOf(boundsOf(board, unit)));
  return surface?.draw(shown, table, homeOrigin, {
    selected: new Set(
      ghost === undefined && wire === undefined
        ? selected
        : [...selected, ghostId],
    ),
    marquee: preview?.area,
    typing,
    whitespace,
    grid: showGrid,
    marks: mark === undefined ? [] : [mark.cell],
    colorsOf:
      colors === undefined
        ? undefined
        : (id, text, language) => colors.of(id, text, language),
    titles,
    files,
    scrolls,
    sought,
    findMarks,
  });
}

export const placedFrom = (
  known: Drawn | undefined,
  pointed: Cell | undefined,
): Cell | undefined =>
  pointed ??
  (known === undefined
    ? undefined
    : {
        column: Math.floor(
          known.origin.column + known.view.width / known.cell.width / 3,
        ),
        row: Math.floor(
          known.origin.row + known.view.height / known.cell.height / 3,
        ),
      });

export const hoverFrom = (
  placing: Placing | undefined,
  typing: Typing | undefined,
  pressing: Pressing | undefined,
  at: Cell | undefined,
): Cell | undefined =>
  placing === undefined &&
  typing === undefined &&
  (pressing === undefined ||
    pressing.gesture.kind === 'connect' ||
    pressing.gesture.kind === 'reroute')
    ? at
    : undefined;

export function cellAt(
  event: { readonly clientX: number; readonly clientY: number },
  known: Drawn,
): Cell {
  return {
    column: Math.floor(
      known.origin.column + (event.clientX - known.left) / known.cell.width,
    ),
    row: Math.floor(
      known.origin.row + (event.clientY - known.top) / known.cell.height,
    ),
  };
}

export function cursorOf(sides: Sides): string {
  if ((sides.left && sides.top) || (sides.right && sides.bottom)) {
    return 'nwse';
  }
  if ((sides.right && sides.top) || (sides.left && sides.bottom)) {
    return 'nesw';
  }
  return sides.left || sides.right ? 'ew' : 'ns';
}
