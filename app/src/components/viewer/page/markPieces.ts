import { groupBytes, hexPair, hexStep } from './hex';
import type { ByteRange, TextRow } from '../shared/protocol';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { SearchOptions } from '../../../lib/shared/searchOptions';
import { matchesIn } from '../../../lib/shared/textMatches';
import type { FindMark } from '../../../components/cells/page/marks';
import { bytesOf } from './encodedBytes';

function firstEndingAfter(matches: readonly ByteRange[], byte: number): number {
  let low = 0;
  let high = matches.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((matches[middle]?.end ?? 0) <= byte) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

export function textMarks(
  row: Pick<TextRow, 'start' | 'end' | 'text'>,
  query: string,
  options: SearchOptions,
  matches: readonly ByteRange[],
  current: ByteRange | undefined,
  encoding: TextEncoding,
): FindMark[] {
  if (query === '' || matches.length === 0) {
    return [];
  }
  const rowMatches: ByteRange[] = [];
  for (
    let index = firstEndingAfter(matches, row.start);
    index < matches.length;
    index++
  ) {
    const match = matches[index];
    if (match === undefined || match.start >= row.end) {
      break;
    }
    rowMatches.push(match);
  }
  if (rowMatches.length === 0) {
    return [];
  }
  const firstMatch = rowMatches[0];
  const lastMatch = rowMatches.at(-1);
  if (
    encoding === 'utf-8' &&
    row.text.includes('\ufffd') &&
    firstMatch !== undefined &&
    lastMatch !== undefined &&
    firstMatch.start >= row.start &&
    lastMatch.end <= row.end
  ) {
    const ranges = matchesIn(row.text, query, options);
    if (ranges.length === rowMatches.length) {
      return ranges.map((range, i) => ({
        start: range.start,
        end: range.end,
        current: rowMatches[i]?.start === current?.start,
      }));
    }
  }
  const marks: FindMark[] = [];
  let at = 0;
  let bytes = 0;
  const charAt = (target: number): number => {
    if (target < bytes) {
      at = 0;
      bytes = 0;
    }
    while (at < row.text.length && bytes < target) {
      const next = at + ((row.text.codePointAt(at) ?? 0) > 0xffff ? 2 : 1);
      bytes += bytesOf(row.text, at, next, encoding);
      at = next;
    }
    return at;
  };
  for (const match of rowMatches) {
    const start = charAt(Math.max(match.start, row.start) - row.start);
    const end =
      match.end >= row.end ? row.text.length : charAt(match.end - row.start);
    if (end > start) {
      marks.push({
        start,
        end,
        current: match.start === current?.start,
      });
    }
  }
  return marks;
}

export function byteMarks(
  offset: number,
  length: number,
  matches: readonly ByteRange[],
  current: ByteRange | undefined,
): FindMark[] {
  const marks: FindMark[] = [];
  const end = offset + length;
  for (
    let index = firstEndingAfter(matches, offset);
    index < matches.length;
    index++
  ) {
    const match = matches[index];
    if (match === undefined || match.start >= end) {
      break;
    }
    marks.push({
      start: Math.max(match.start, offset) - offset,
      end: Math.min(match.end, end) - offset,
      current: match.start === current?.start,
    });
  }
  return marks;
}

const hexColumn = (byte: number) =>
  byte * hexStep + (byte >= groupBytes ? 1 : 0);

export function hexMarks(marks: readonly FindMark[]): FindMark[] {
  return marks.map((mark) => ({
    ...mark,
    start: hexColumn(mark.start),
    end: hexColumn(mark.end - 1) + hexPair,
  }));
}

const movedBy = (column: number, marks: readonly FindMark[]): FindMark[] =>
  marks.map((mark) => ({
    ...mark,
    start: mark.start + column,
    end: mark.end + column,
  }));

export function hexLineMarks(
  marks: readonly FindMark[],
  bytesAt: number,
  textAt: number,
): FindMark[] {
  return [...movedBy(bytesAt, hexMarks(marks)), ...movedBy(textAt, marks)];
}
