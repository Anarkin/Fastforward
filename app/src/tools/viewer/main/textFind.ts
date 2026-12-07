import {
  markBytesOf,
  startsWithMark,
  markCharacter,
} from '../../../components/encodings/shared/byteOrderMarks';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  codingOf,
  type TextCoding,
} from '../../../components/encodings/main/textCodings';
import type { ReadBytes } from '../../../lib/main/fileBlocks';
import {
  maxMatches,
  matchesIn,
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
  const marked =
    !text.startsWith(markCharacter) && startsWithMark(bytes, 'utf-8');
  const skipped = marked ? (markBytesOf('utf-8')?.length ?? 0) : 0;
  let lastIndex = 0;
  let lastByte = skipped;
  return (index) => {
    if (index < lastIndex) {
      lastIndex = 0;
      lastByte = skipped;
    }
    while (lastIndex < index) {
      lastByte += sequenceLength(bytes, lastByte);
      lastIndex += (text.codePointAt(lastIndex) ?? 0) > 0xffff ? 2 : 1;
    }
    return lastByte - skipped;
  };
}

function byteOffsets(
  text: string,
  bytes: Uint8Array,
  encoding: TextEncoding,
): (index: number) => number {
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    const skipped =
      !text.startsWith(markCharacter) && startsWithMark(bytes, encoding)
        ? 2
        : 0;
    return (index) => skipped + index * 2;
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
): Promise<FindRange[] | 'slow' | 'stopped'> {
  if (!options.regex) {
    return matchesIn(text, query, options, limit);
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
  const found = await patterns.ranges(lines, query, options, signal, limit);
  return typeof found === 'string'
    ? found
    : found.flatMap((ranges, line) =>
        ranges.map(({ start, end }) => ({
          start: (starts[line] ?? 0) + start,
          end: (starts[line] ?? 0) + end,
        })),
      );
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
  if (query === '') {
    return { matches, capped: false };
  }
  const coding = codingOf(encoding);
  const overlap = options.regex
    ? lineReach
    : query.length * widestCharacter + widestCharacter;
  let position = 0;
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
    const offset = byteOffsets(text, decoded, encoding);
    const ranges = await rangesIn(
      text,
      query,
      options,
      patterns,
      signal,
      limit - matches.length + lead,
    );
    if (ranges === 'stopped' || signal?.aborted) {
      return undefined;
    }
    if (ranges === 'slow') {
      return { matches, capped: false, slow: true };
    }
    for (const range of ranges) {
      const start = offset(range.start);
      if (start < lead) {
        continue;
      }
      if (start >= core || matches.length >= limit) {
        break;
      }
      matches.push({
        start: from + start,
        end: from + offset(range.end),
      });
    }
    position = from + core;
    lead = core - coding.boundaryBefore(bytes, core - 1);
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
