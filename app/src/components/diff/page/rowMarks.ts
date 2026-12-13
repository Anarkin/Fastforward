import { useDeferredValue, useMemo } from 'react';
import {
  leastMark,
  marksScale,
  shareSeen,
} from '../../../lib/page/scrollbarTicks';
import { matchMarks, changedMarks, type ChangeMark } from './changeMarks';
import type { DiffRow } from './rows';
import { markedRows } from './rowMeasures';

interface MarksInput {
  readonly rows: readonly DiffRow[];
  readonly currentKey: string | undefined;
  readonly keys: readonly (readonly string[])[];
  readonly matched: ReadonlyMap<string, unknown>;
  readonly least: number;
  readonly sizes: readonly number[];
}

const noMarksInput: MarksInput = {
  rows: [],
  currentKey: undefined,
  keys: [],
  matched: new Map(),
  least: 0,
  sizes: [],
};

export function diffMarks(
  rows: readonly DiffRow[],
  keys: readonly (readonly string[])[],
  matchedLines: ReadonlyMap<string, unknown>,
  least: number,
  measured?: (index: number) => number | undefined,
  currentKey?: string,
): ChangeMark[] {
  const heights = markedRows(rows, measured);
  const matched = new Set(
    keys.flatMap((row, index) =>
      row.some((key) => matchedLines.has(key)) ? [index] : [],
    ),
  );
  const current = keys.findIndex((row) =>
    row.some((key) => key === currentKey),
  );
  return [
    ...changedMarks(heights, least),
    ...matchMarks(heights, matched, least),
    ...(current === -1
      ? []
      : matchMarks(heights, new Set([current]), least).map((mark) => ({
          ...mark,
          kind: 'current' as const,
        }))),
  ];
}

export interface DiffScrollbarMarks {
  readonly marks: readonly ChangeMark[];
  readonly scale: number;
  readonly seen: number;
}

function markedSizes(
  rows: readonly DiffRow[],
  estimateSize: (index: number) => number,
  errorSize: number | undefined,
): { readonly sizes: readonly number[]; readonly total: number } {
  let total = 0;
  const sizes = rows.map((row, index) => {
    const size =
      row.kind === 'error' && errorSize !== undefined
        ? errorSize
        : estimateSize(index);
    total += size;
    return size;
  });
  return { sizes, total };
}

export function useDiffMarks({
  rows,
  keys,
  rangesByLine,
  currentKey,
  viewport,
  estimateSize,
  errorSize,
}: {
  readonly rows: readonly DiffRow[];
  readonly currentKey: string | undefined;
  readonly keys: readonly (readonly string[])[];
  readonly rangesByLine: ReadonlyMap<string, unknown>;
  readonly viewport: number;
  readonly estimateSize: (index: number) => number;
  readonly errorSize?: number | undefined;
}): DiffScrollbarMarks {
  const { sizes, total } = useMemo(
    () => markedSizes(rows, estimateSize, errorSize),
    [rows, estimateSize, errorSize],
  );
  const least = leastMark(total, viewport);
  const marksInput = useDeferredValue(
    useMemo(
      () => ({
        rows,
        currentKey,
        keys,
        matched: rangesByLine,
        least,
        sizes,
      }),
      [rows, currentKey, keys, rangesByLine, least, sizes],
    ),
    noMarksInput,
  );
  const marks = useMemo(
    () =>
      diffMarks(
        marksInput.rows,
        marksInput.keys,
        marksInput.matched,
        marksInput.least,
        (index) => marksInput.sizes[index],
        marksInput.currentKey,
      ),
    [marksInput],
  );
  return {
    marks,
    scale: marksScale(total, viewport),
    seen: shareSeen(total, viewport),
  };
}
