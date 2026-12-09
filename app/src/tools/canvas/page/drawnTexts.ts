import {
  drawScreenRow,
  type RowPart,
  type RowsLook,
} from '../../../components/cells/page/cellPainting';
import type { ScreenRow } from '../../../components/cells/page/lines';
import type { FindMark } from '../../../components/cells/page/marks';
import type { TextDrawing } from '../../../components/cells/page/textCells';
import { charAt, columnIn } from '../../../components/cells/page/textPlaces';
import { breakSelected } from '../../../components/cells/page/textSelection';
import { unitAtColumn } from '../../../lib/page/columns';
import { widthsFor, type TextWidths } from '../../../lib/page/textWidths';
import type { Screen, TextBlock } from './screen';

const noMarks: readonly FindMark[] = [];

const hasVisibleBreak = (
  row: ScreenRow,
  blanks: boolean,
  startColumn: number,
  endColumn: number,
): boolean =>
  (row.breakAt !== undefined &&
    row.breakAt >= startColumn &&
    row.breakAt < endColumn) ||
  (!blanks &&
    row.hanging.some(
      ({ column }) => column >= startColumn && column < endColumn,
    ));

function hasVisibleEnding(
  row: ScreenRow,
  widths: TextWidths,
  blanks: boolean,
  startColumn: number,
  endColumn: number,
  atLeftViewportEdge: boolean,
): boolean {
  const { ending, text } = row.row;
  if (!blanks || ending === undefined || row.to < text.length) {
    return false;
  }
  const end = columnIn(widths, text, row, row.to);
  const extra = text.endsWith('\r') ? 1 : 0;
  const startsVisible = atLeftViewportEdge
    ? end + ending.length + extra > startColumn
    : end >= startColumn;
  return startsVisible && end < endColumn;
}

function ownedParts(
  screen: Screen,
  block: TextBlock,
  row: ScreenRow,
  down: number,
  widths: TextWidths,
  blanks: boolean,
): RowPart[] {
  const visibleStart = Math.max(0, screen.column - block.column);
  const visibleEnd = Math.min(
    block.room,
    screen.column + screen.columns - block.column,
  );
  if (visibleStart >= visibleEnd) {
    return [];
  }
  const { text } = row.row;
  const rowWidths = widthsFor(text, widths);
  const first = block.first ?? 0;
  const parts: RowPart[] = [];
  const rowOffset = down * screen.columns;
  const leftOffset = block.column - screen.column;
  let start: number | undefined;
  const flush = (end: number) => {
    if (start === undefined) {
      return;
    }
    const startColumn = start + first;
    const endColumn = end + first;
    const atLeftViewportEdge = start === visibleStart && visibleStart > 0;
    let from =
      startColumn <= row.indent
        ? row.from
        : atLeftViewportEdge
          ? (unitAtColumn(
              text,
              row.from,
              row.to,
              row.indent,
              startColumn,
              rowWidths,
            )?.from ?? row.to)
          : charAt(widths, text, row, startColumn);
    const to =
      endColumn <= row.indent
        ? row.from
        : end === visibleEnd && visibleEnd < block.room
          ? (unitAtColumn(
              text,
              row.from,
              row.to,
              row.indent,
              endColumn - 1,
              rowWidths,
            )?.to ?? row.to)
          : charAt(widths, text, row, endColumn);
    if (
      atLeftViewportEdge &&
      from === row.to &&
      row.to > row.from &&
      row.to >= text.length &&
      row.row.cut !== true &&
      breakSelected(block.selection, row.row) &&
      columnIn(widths, text, row, row.to) === startColumn
    ) {
      from =
        unitAtColumn(
          text,
          row.from,
          row.to,
          row.indent,
          startColumn - 1,
          rowWidths,
        )?.from ?? row.from;
    }
    if (
      to > from ||
      (parts.length === 0 &&
        (hasVisibleBreak(row, blanks, startColumn, endColumn) ||
          hasVisibleEnding(
            row,
            widths,
            blanks,
            startColumn,
            endColumn,
            atLeftViewportEdge,
          )))
    ) {
      parts.push({ from, to, column: columnIn(widths, text, row, from) });
    }
    start = undefined;
  };
  for (let column = visibleStart; column < visibleEnd; column++) {
    if (screen.owners[rowOffset + leftOffset + column] === block.owner) {
      start ??= column;
    } else {
      flush(column);
    }
  }
  flush(visibleEnd);
  return parts;
}

const chosenAt = (
  screen: Screen,
  block: TextBlock,
  part: RowPart,
  down: number,
): boolean => {
  const across = Math.min(
    screen.columns - 1,
    Math.max(
      0,
      block.column + part.column - (block.first ?? 0) - screen.column,
    ),
  );
  return screen.chosen[down * screen.columns + across] === 1;
};

export function drawTexts(
  screen: Screen,
  base: TextDrawing,
  chosenBase: TextDrawing,
  rowHeight: number,
  above: number,
): void {
  const { advance } = base.tiles.metrics;
  for (const block of screen.texts) {
    const left = Math.round(
      base.left + (block.column - screen.column) * advance,
    );
    const first = block.first ?? 0;
    const placed = { first, left, limit: block.wrapAt ?? Infinity };
    const drawing: TextDrawing = { ...base, ...placed };
    const chosenDrawing: TextDrawing = { ...chosenBase, ...placed };
    const { kind } = block;
    const look: RowsLook = {
      wrapAt: block.wrapAt,
      segmentsOf:
        block.segmentsOf ??
        (kind === undefined
          ? undefined
          : (line) => [{ text: line.text, kind }]),
      marksOf: block.marksOf ?? (() => noMarks),
      showWhitespace: base.blanks,
      widths: base.widths,
      first,
      selection: block.selection,
      left,
    };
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
      const down = block.row + index - screen.row;
      for (const part of ownedParts(
        screen,
        block,
        row,
        down,
        base.widths,
        base.blanks,
      )) {
        drawScreenRow(
          chosenAt(screen, block, part, down) ? chosenDrawing : drawing,
          look,
          row,
          part,
          down * rowHeight - above,
        );
      }
    }
  }
}
