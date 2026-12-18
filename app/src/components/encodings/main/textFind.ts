import { markBytesOf, startsWithMark } from '../shared/byteOrderMarks';
import type { TextEncoding } from '../shared/textEncodings';
import { codingOf, type TextCoding } from './textCodings';
import type { ReadBytes } from '../../../lib/main/fileBlocks';
import {
  expandedQueryLength,
  maxMatches,
  matchesIn,
  validSearch,
  type FindRange,
} from '../../../lib/shared/textMatches';
import type { SearchOptions } from '../../../lib/shared/searchOptions';
import { inThread, type PatternSearch } from '../../../lib/main/patternSearch';

const defaultChunk = 1024 * 1024;
const widestCharacter = 4;
const lineReach = 64 * 1024;

function continuationRange(lead: number): readonly [number, number] {
  return lead === 0xe0
    ? [0xa0, 0xbf]
    : lead === 0xed
      ? [0x80, 0x9f]
      : lead === 0xf0
        ? [0x90, 0xbf]
        : lead === 0xf4
          ? [0x80, 0x8f]
          : [0x80, 0xbf];
}

function sequenceLength(bytes: Uint8Array, at: number): number {
  const lead = bytes[at] ?? 0;
  const length =
    lead < 0x80
      ? 1
      : lead >= 0xc2 && lead <= 0xdf
        ? 2
        : lead >= 0xe0 && lead <= 0xef
          ? 3
          : lead >= 0xf0 && lead <= 0xf4
            ? 4
            : 1;
  const [low, high] = continuationRange(lead);
  for (let next = 1; next < length; next++) {
    const byte = bytes[at + next];
    const [from, to] = next === 1 ? [low, high] : [0x80, 0xbf];
    if (byte === undefined || byte < from || byte > to) {
      return next;
    }
  }
  return length;
}

function utf8Offsets(
  text: string,
  bytes: Uint8Array,
): (index: number) => number {
  let lastIndex = 0;
  let lastByte = 0;
  return (index) => {
    if (index < lastIndex) {
      lastIndex = 0;
      lastByte = 0;
    }
    while (lastIndex < index) {
      lastByte += sequenceLength(bytes, lastByte);
      lastIndex += (text.codePointAt(lastIndex) ?? 0) > 0xffff ? 2 : 1;
    }
    return lastByte;
  };
}

function byteOffsets(
  text: string,
  bytes: Uint8Array,
  encoding: TextEncoding,
): (index: number) => number {
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    return (index) => Math.min(bytes.length, index * 2);
  }
  if (encoding !== 'utf-8') {
    return (index) => index;
  }
  return utf8Offsets(text, bytes);
}

function lineEndAfter(
  bytes: Buffer,
  from: number,
  end: number,
  coding: TextCoding,
): number | undefined {
  const { unit, newline, carriageReturn } = coding;
  const unitAt = (at: number, wanted: Buffer) =>
    bytes.subarray(at, at + unit).equals(wanted);
  for (let at = from + ((unit - (from % unit)) % unit); at + unit <= end;) {
    if (unitAt(at, newline)) {
      return at + unit;
    }
    if (unitAt(at, carriageReturn) && at + unit * 2 <= end) {
      return unitAt(at + unit, newline) ? at + unit * 2 : at + unit;
    }
    const feed = bytes.indexOf(newline, at + 1);
    const lone = bytes.indexOf(carriageReturn, at + 1);
    const next = Math.min(feed === -1 ? end : feed, lone === -1 ? end : lone);
    at = next + ((unit - (next % unit)) % unit);
  }
  return undefined;
}

const lineBreaks = /\r\n|[\n\r]/g;

async function rangesIn(
  text: string,
  query: string,
  options: SearchOptions,
  patterns: PatternSearch,
  signal: AbortSignal | undefined,
  limit: number,
  startAt: number,
): Promise<FindRange[] | 'slow' | 'stopped'> {
  if (!options.regex) {
    return matchesIn(text, query, options, limit, startAt);
  }
  const starts: number[] = [];
  const lines: string[] = [];
  let at = 0;
  for (const { index } of [
    ...text.matchAll(lineBreaks),
    { index: text.length },
  ]) {
    starts.push(at);
    lines.push(text.slice(at, index));
    at = index + (text.startsWith('\r\n', index) ? 2 : 1);
  }
  let firstLine = 0;
  while (
    firstLine < lines.length &&
    (starts[firstLine] ?? 0) + (lines[firstLine]?.length ?? 0) < startAt
  ) {
    firstLine += 1;
  }
  if (firstLine >= lines.length) {
    return [];
  }
  const slicedLines = firstLine === 0 ? lines : lines.slice(firstLine);
  const firstStart = Math.max(0, startAt - (starts[firstLine] ?? 0));
  const found = await patterns.ranges(
    slicedLines,
    query,
    options,
    signal,
    limit,
    firstStart,
  );
  return typeof found === 'string'
    ? found
    : found.flatMap((ranges, index) => {
        const lineStart = starts[firstLine + index] ?? 0;
        return ranges.map(({ start, end }) => ({
          start: lineStart + start,
          end: lineStart + end,
        }));
      });
}

export async function findInFile(
  read: ReadBytes,
  size: number,
  query: string,
  options: SearchOptions,
  encoding: TextEncoding,
  {
    chunk = defaultChunk,
    limit = maxMatches,
    signal,
    onChunk,
    patterns = inThread,
  }: {
    readonly chunk?: number;
    readonly limit?: number;
    readonly signal?: AbortSignal;
    readonly onChunk?: (matches: readonly FindRange[]) => void;
    readonly patterns?: PatternSearch;
  } = {},
): Promise<
  | {
      readonly matches: FindRange[];
      readonly capped: boolean;
      readonly slow?: true;
    }
  | undefined
> {
  const matches: FindRange[] = [];
  if (query === '' || !validSearch(query, options)) {
    return { matches, capped: false };
  }
  const coding = codingOf(encoding);
  const overlap = options.regex
    ? lineReach
    : expandedQueryLength(query, options.caseSensitive) * widestCharacter +
      widestCharacter;
  const mark = markBytesOf(encoding);
  let position = 0;
  if (mark !== undefined && size >= mark.length) {
    const head = await read(0, mark.length);
    if (signal?.aborted) {
      return undefined;
    }
    if (startsWithMark(head, encoding)) {
      position = mark.length;
    }
  }
  let lead = 0;
  while (position < size && matches.length < limit) {
    const from = position - lead;
    const asked = lead + chunk + overlap;
    const bytes = await read(from, asked);
    if (signal?.aborted) {
      return undefined;
    }
    const ended = bytes.length < asked;
    const last = ended || from + bytes.length >= size;
    const end = last
      ? bytes.length
      : coding.boundaryBefore(bytes, bytes.length);
    const nominal = Math.min(lead + chunk, end);
    const core =
      last || position + chunk >= size
        ? end
        : ((options.regex
            ? lineEndAfter(bytes, nominal, end, coding)
            : undefined) ??
          Math.max(lead + coding.unit, coding.boundaryBefore(bytes, nominal)));
    const decoded = bytes.subarray(0, end);
    const text = coding.decode(decoded);
    const startChar =
      lead > 0 ? coding.decode(decoded.subarray(0, lead)).length : 0;
    const offset = byteOffsets(text, decoded, encoding);
    const ranges = await rangesIn(
      text,
      query,
      options,
      patterns,
      signal,
      limit - matches.length + lead,
      startChar,
    );
    if (ranges === 'stopped' || signal?.aborted) {
      return undefined;
    }
    if (ranges === 'slow') {
      return { matches, capped: false, slow: true };
    }
    let lastEnd = from + core;
    for (const range of ranges) {
      const start = offset(range.start);
      if (start < lead) {
        continue;
      }
      if (start >= core || matches.length >= limit) {
        break;
      }
      const matchEnd = from + offset(range.end);
      matches.push({
        start: from + start,
        end: matchEnd,
      });
      if (matchEnd > lastEnd) {
        lastEnd = matchEnd;
      }
    }
    const nextInChunk = Math.min(end, lastEnd - from);
    position = from + nextInChunk;
    lead =
      nextInChunk > 0
        ? nextInChunk - coding.boundaryBefore(bytes, nextInChunk - 1)
        : 0;
    onChunk?.(matches);
    if (signal?.aborted) {
      return undefined;
    }
    if (ended) {
      break;
    }
  }
  return { matches, capped: matches.length >= limit };
}
