import { mostCanvas } from '../../../components/cells/page/cellView';
import type { ScreenRow } from '../../../components/cells/page/lines';
import { useMemo, useState } from 'react';
import { wholeLineBytes } from '../shared/protocol';
import { type TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { TextWidths } from '../../../lib/page/textWidths';
import {
  keptColumnsOf,
  shownWithin,
  widestColumns,
} from '../../../lib/page/columns';
import { bytesOf } from './encodedBytes';
import type { WholeText } from './textColors';

const sidewaysStep = 32;

const sidewaysMargin = 64;

export const steppedColumn = (column: number): number =>
  Math.floor(column / sidewaysStep) * sidewaysStep;

export function pagedCellSpan({
  whole,
  across,
  shownColumns,
  width,
  char,
  ratio,
}: {
  readonly whole: boolean;
  readonly across: number;
  readonly shownColumns: number;
  readonly width: number | undefined;
  readonly char: number;
  readonly ratio: number;
}): { readonly first: number; readonly columns: number } {
  const cellPixels = char > 0 && ratio > 0 ? Math.round(char * ratio) : 0;
  const maxColumns =
    cellPixels > 0
      ? Math.max(1, Math.floor(mostCanvas / cellPixels))
      : Infinity;
  if (!whole) {
    return {
      first: 0,
      columns: Math.max(1, Math.min(shownColumns + 2, maxColumns)),
    };
  }
  const extra = Math.max(0, maxColumns - shownColumns);
  const rightMargin = Math.min(
    sidewaysMargin,
    Math.max(sidewaysStep, Math.ceil(extra / 2)),
    extra,
  );
  const leftMargin = Math.min(sidewaysMargin, extra - rightMargin);
  const first = Math.max(0, across - leftMargin);
  const last = Math.min(
    across + shownColumns + rightMargin,
    Math.max(width ?? 0, shownColumns),
  );
  return {
    first,
    columns: Math.max(1, Math.min(last - first, maxColumns)),
  };
}

export function useSideways({
  whole,
  text,
  rows,
  shown,
  tab,
  version,
  rowsVersion,
  encoding,
  counting,
  columns,
  across,
}: {
  readonly whole: boolean;
  readonly text: WholeText | undefined;
  readonly rows: readonly ScreenRow[];
  readonly shown: readonly ScreenRow[];
  readonly tab: string;
  readonly version: string | undefined;
  readonly rowsVersion: string | undefined;
  readonly encoding: TextEncoding;
  readonly counting: TextWidths;
  readonly columns: number | undefined;
  readonly across: number;
}) {
  const widestLine = useMemo(
    () =>
      whole && text !== undefined
        ? widestColumns(
            text.text,
            counting,
            (line) => bytesOf(line, 0, line.length, encoding) <= wholeLineBytes,
          )
        : 0,
    [whole, text, counting, encoding],
  );
  const rowsMatch = rowsVersion === version;
  const widest = useMemo(
    () =>
      whole && (rowsMatch || text !== undefined)
        ? rowsMatch
          ? rows.reduce(
              (most, row) =>
                Math.max(most, keptColumnsOf(row.row.text, counting)),
              widestLine,
            )
          : widestLine
        : undefined,
    [rows, whole, rowsMatch, text, counting, widestLine],
  );
  const widthKey = `${tab}:${version ?? ''}:${encoding}:${counting.tabSize ?? ''}`;
  const [wide, setWide] = useState({ key: widthKey, columns: 0 });
  if (
    widest !== undefined &&
    (wide.key !== widthKey || widest > wide.columns)
  ) {
    setWide({
      key: widthKey,
      columns: wide.key === widthKey ? Math.max(wide.columns, widest) : widest,
    });
  }
  const shownColumns =
    columns !== undefined && Number.isFinite(columns) ? columns : 0;
  const partOf = (row: ScreenRow) =>
    whole
      ? shownWithin(
          row.row.text,
          row.from,
          row.to,
          Math.max(0, across - sidewaysMargin),
          across + shownColumns + sidewaysMargin,
          counting,
        )
      : { from: row.from, to: row.to, column: row.indent };
  return {
    width: whole && wide.key === widthKey ? wide.columns : undefined,
    parts: shown.map(partOf),
    partOf,
  };
}
