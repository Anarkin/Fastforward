import { ellipsis } from '../../../components/cells/page/runText';
import type { SegmentsOf } from '../../../components/cells/page/cellPainting';
import { codeSegments } from '../../../components/syntax/page/codeSegments';
import type { LineRanges } from '../../../components/syntax/page/engine';
import type { ColoredSegment } from '../../../components/syntax/page/lineColors';
import { seenCells } from '../../../components/cells/page/textPlaces';
import type { TextSelection } from '../../../components/cells/page/textSelection';
import { columnsOf } from '../../../lib/page/columns';
import type { TextWidths } from '../../../lib/page/textWidths';
import { strings } from '../../../lib/shared/strings';
import type { GridBox } from './grid';
import { middleCellOf, type Route } from './routes';
import { linesOf, placeOf, rowsOf, textPlaceOf, type Place } from './nodeText';
import type { Painter, Screen, TextBlock } from './screen';
import type { RowMarks } from './finds';

export interface TextArea extends GridBox {
  readonly room: number;
  readonly wrapAt: number | undefined;
}

const breakColumns = 2;

export function textAreaOf(box: GridBox): TextArea {
  const padding = box.columns >= 5 ? 1 : 0;
  const room = box.columns - 2 - padding;
  return {
    column: box.column + 1 + padding,
    row: box.row + 1,
    columns: box.columns - 2 - 2 * padding,
    rows: box.rows - 2,
    room,
    wrapAt: Math.max(1, room - breakColumns),
  };
}

export function labelAreaOf(box: GridBox): TextArea {
  const room = box.columns - 6;
  return {
    column: box.column + 3,
    row: box.row,
    columns: Math.max(0, room),
    rows: 1,
    room,
    wrapAt: undefined,
  };
}

export function edgeLabelAreaOf(
  route: Route,
  text: string,
  widths: TextWidths,
): TextArea | undefined {
  const middle = middleCellOf(route);
  if (middle === undefined) {
    return undefined;
  }
  const room = lineWidthOf(text, widths);
  const column = middle.column - Math.floor((room + 2) / 2) + 1;
  return {
    column,
    row: middle.row,
    columns: room,
    rows: 1,
    room,
    wrapAt: undefined,
  };
}

export const sidewaysOf = (
  place: Place | undefined,
  room: number,
  whole: number,
): number =>
  place === undefined
    ? 0
    : Math.max(0, place.column - (place.column >= whole ? room : room - 1));

export function scrollOf(
  place: Place | undefined,
  area: GridBox,
  rows: number,
  kept = 0,
): number {
  const most = Math.max(0, rows - area.rows);
  const within = Math.max(0, Math.min(kept, most));
  if (place === undefined) {
    return within;
  }
  return Math.min(
    Math.max(within, place.row - (area.rows - 1), 0),
    Math.max(0, place.row),
  );
}

export interface Typed {
  readonly anchor: number;
  readonly head: number;
  readonly assoc?: number | undefined;
  readonly scroll?: number | undefined;
  readonly scrollFree?: true | undefined;
}

function selectionOf(
  rows: Parameters<typeof textPlaceOf>[0],
  { anchor, head }: Typed,
): TextSelection | undefined {
  const from = textPlaceOf(rows, anchor);
  const to = textPlaceOf(rows, head);
  return anchor === head || from === undefined || to === undefined
    ? undefined
    : { anchor: from, focus: to };
}

export function coloredSegments(text: string, colors: LineRanges): SegmentsOf {
  const byStart = new Map<number, readonly ColoredSegment[]>();
  let start = 0;
  for (const [at, line] of text.split('\n').entries()) {
    byStart.set(start, codeSegments(line, [colors[at] ?? []]));
    start += line.length + 1;
  }
  return (row) => byStart.get(row.start);
}

export const linkSegments =
  (from: number, kind: string): SegmentsOf =>
  (line) =>
    line.start >= from ? [{ text: line.text, kind }] : undefined;

export function paintText(
  painter: Painter,
  {
    owner,
    area,
    text,
    widths,
    typed,
    scroll: kept,
    segmentsOf,
    marksOf,
  }: {
    readonly owner: number;
    readonly area: TextArea;
    readonly text: string;
    readonly widths: TextWidths;
    readonly typed?: Typed | undefined;
    readonly scroll?: number | undefined;
    readonly segmentsOf?: SegmentsOf | undefined;
    readonly marksOf?: RowMarks | undefined;
  },
): { readonly scroll: number; readonly total: number } | undefined {
  if (area.room <= 0 || area.rows <= 0) {
    return undefined;
  }
  const rows = rowsOf(text, area.wrapAt, widths);
  const place =
    typed === undefined
      ? undefined
      : placeOf(rows, typed.head, widths, typed.assoc);
  const scroll = scrollOf(
    typed?.scrollFree === true ? undefined : place,
    area,
    rows.length,
    typed === undefined ? kept : typed.scroll,
  );
  painter.text({
    owner,
    column: area.column,
    row: area.row,
    rows: rows.slice(scroll, scroll + area.rows),
    wrapAt: area.wrapAt,
    room: area.room,
    selection: typed === undefined ? undefined : selectionOf(rows, typed),
    segmentsOf,
    marksOf,
  });
  if (
    place !== undefined &&
    place.row >= scroll &&
    place.row - scroll < area.rows
  ) {
    painter.caret({
      start: area.column,
      column: area.column + place.column,
      row: area.row + place.row - scroll,
      cells: place.cells,
      under: place.under,
    });
  }
  return { scroll, total: rows.length };
}

export function thumbOf(
  shown: number,
  total: number,
  scroll: number,
): { readonly top: number; readonly rows: number } | undefined {
  if (total <= shown || shown <= 0) {
    return undefined;
  }
  const rows = Math.max(
    1,
    Math.min(shown, Math.round((shown * shown) / total)),
  );
  const room = shown - rows;
  if (room <= 0) {
    return undefined;
  }
  const top = Math.round((scroll / (total - shown)) * room);
  return { top: Math.max(0, Math.min(room, top)), rows };
}

export function paintLine(
  painter: Painter,
  {
    column,
    row,
    text,
    room,
    kind,
    widths,
    typed,
    marksOf,
  }: {
    readonly column: number;
    readonly row: number;
    readonly text: string;
    readonly room: number;
    readonly kind: string | undefined;
    readonly widths: TextWidths;
    readonly typed?: Typed | undefined;
    readonly marksOf?: RowMarks | undefined;
  },
): void {
  const [line] = linesOf(text);
  if (line === undefined || room < 0) {
    return;
  }
  const rows = rowsOf(line.text, undefined, widths);
  const whole = Math.ceil(columnsOf(line.text, widths));
  const width = Math.min(room, whole);
  const cut = typed === undefined && whole > room && width > 0;
  const place =
    typed === undefined
      ? undefined
      : placeOf(rows, typed.head, widths, typed.assoc);
  const first = sidewaysOf(place, room, whole);
  const { screen } = painter;
  const owner = painter.nextOwner();
  if (row >= screen.row && row < screen.row + screen.rows) {
    const start = Math.max(column - 1, screen.column);
    const stop = Math.min(column + width, screen.column + screen.columns - 1);
    for (let at = start; at <= stop; at++) {
      painter.clear(at, row);
      painter.claim(at, row, owner);
    }
  }
  painter.text({
    owner,
    column,
    row,
    rows,
    wrapAt: undefined,
    room: cut ? width - 1 : width,
    first,
    kind,
    selection: typed === undefined ? undefined : selectionOf(rows, typed),
    marksOf,
  });
  if (cut) {
    painter.glyph(column + width - 1, row, ellipsis, 1, kind);
  }
  if (place !== undefined && place.column - first <= width) {
    painter.caret({
      start: column,
      column: column + place.column - first,
      row,
      cells: place.cells,
      under: place.under,
    });
  }
}

export function lineWidthOf(text: string, widths: TextWidths): number {
  const [line] = linesOf(text);
  return line === undefined ? 0 : Math.ceil(columnsOf(line.text, widths));
}

function seeCell(
  screen: Screen,
  block: TextBlock,
  { column, row }: { readonly column: number; readonly row: number },
  text: string,
): void {
  const shown = column - (block.first ?? 0);
  const across = block.column + shown - screen.column;
  const down = row - screen.row;
  const at = down * screen.columns + across;
  if (
    shown >= 0 &&
    shown < block.room &&
    across >= 0 &&
    across < screen.columns &&
    down >= 0 &&
    down < screen.rows &&
    screen.owners[at] === block.owner
  ) {
    screen.seen[at] = text;
  }
}

export function seeTexts(screen: Screen, widths: TextWidths): void {
  for (const block of screen.texts) {
    const rowStart = Math.max(0, screen.row - block.row);
    const rowEnd = Math.min(
      block.rows.length,
      screen.row + screen.rows - block.row,
    );
    for (let index = rowStart; index < rowEnd; index++) {
      const row = block.rows[index];
      if (row === undefined) {
        continue;
      }
      const at = block.row + index;
      const cells = seenCells(widths, row.row.text, row);
      for (const [place, { column, text }] of cells.entries()) {
        const next = cells[place + 1]?.column ?? Math.ceil(column + 1);
        for (let cell = column; cell < next; cell++) {
          seeCell(
            screen,
            block,
            { column: cell, row: at },
            cell === column || text === ' ' ? text : '',
          );
        }
      }
      if (row.breakAt !== undefined) {
        seeCell(
          screen,
          block,
          { column: row.breakAt, row: at },
          strings.symbols.breaks,
        );
      }
    }
  }
}
