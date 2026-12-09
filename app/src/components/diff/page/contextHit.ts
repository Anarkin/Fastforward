import {
  isEmpty,
  ordered,
  type TextSelection,
} from '../../cells/page/textSelection';
import type { DiffFile } from './diff';
import type { DiffRow } from './rows';

export interface DiffRowSelection {
  readonly pane: number;
  readonly firstRow: number;
  readonly lastRow: number;
}

export interface DiffContextHit {
  readonly x: number;
  readonly y: number;
  readonly rows: readonly DiffRow[];
  readonly files: readonly DiffFile[];
  readonly rowIndex: number;
  readonly row: DiffRow;
  readonly selection: DiffRowSelection | undefined;
}

export interface RowMeasure {
  readonly start: number;
  readonly size: number;
}

export interface RectBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export function rowSelectionOf(
  pane: number,
  selected: TextSelection,
): DiffRowSelection | undefined {
  if (isEmpty(selected)) {
    return undefined;
  }
  const { first, last } = ordered(selected);
  const lastRow =
    last.start > first.start && last.char === 0 ? last.start - 1 : last.start;
  return { pane, firstRow: first.start, lastRow };
}

function rowIndexAt(
  measurements: readonly (RowMeasure | undefined)[],
  count: number,
  offset: number,
): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((measurements[middle]?.start ?? Infinity) <= offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return Math.max(0, low - 1);
}

export function diffContextHitAt(input: {
  readonly byKeyboard: boolean;
  readonly clientX: number;
  readonly clientY: number;
  readonly listBox: RectBox;
  readonly spacerTop: number;
  readonly rows: readonly DiffRow[];
  readonly files: readonly DiffFile[];
  readonly measurements: readonly (RowMeasure | undefined)[];
  readonly selection: DiffRowSelection | undefined;
}): DiffContextHit | undefined {
  const {
    byKeyboard,
    clientX,
    clientY,
    listBox,
    spacerTop,
    rows,
    files,
    measurements,
    selection,
  } = input;
  const total = measurements[rows.length - 1];
  if (rows.length === 0 || total === undefined) {
    return undefined;
  }
  if (byKeyboard) {
    if (selection === undefined) {
      return undefined;
    }
    const row = rows[selection.firstRow];
    const place = measurements[selection.firstRow];
    if (row === undefined || place === undefined) {
      return undefined;
    }
    const rawY = spacerTop + place.start + place.size;
    const y = Math.min(listBox.bottom, Math.max(listBox.top, rawY));
    const x = Math.min(listBox.right, listBox.left + 24);
    return {
      x,
      y,
      rows,
      files,
      rowIndex: selection.firstRow,
      row,
      selection,
    };
  }
  if (
    clientX < listBox.left ||
    clientX > listBox.right ||
    clientY < listBox.top ||
    clientY > listBox.bottom
  ) {
    return undefined;
  }
  const offsetY = clientY - spacerTop;
  if (offsetY < 0 || offsetY >= total.start + total.size) {
    return undefined;
  }
  const index = rowIndexAt(measurements, rows.length, offsetY);
  const place = measurements[index];
  const row = rows[index];
  if (
    place === undefined ||
    row === undefined ||
    offsetY < place.start ||
    offsetY >= place.start + place.size
  ) {
    return undefined;
  }
  return {
    x: clientX,
    y: clientY,
    rows,
    files,
    rowIndex: index,
    row,
    selection,
  };
}
