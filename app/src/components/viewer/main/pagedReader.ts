import { byteOrderMarkOf } from '../../../components/encodings/shared/byteOrderMarks';
import {
  isUtf8,
  looksBinary,
  utf16Order,
  utf8CheckBytes,
} from '../../../components/encodings/main/encodingDetection';
import { codingOf } from '../../../components/encodings/main/textCodings';
import { findInFile } from '../../../components/encodings/main/textFind';
import {
  isTextEncoding,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import { maxColoredBytes } from '../../../components/syntax/shared/colorLimit';
import type { ReadBytes } from '../../../lib/main/fileBlocks';
import type { PatternSearch } from '../../../lib/main/patternSearch';
import { isSearchOptions } from '../../../lib/shared/searchOptions';
import {
  maxBytesAsked,
  maxFindLength,
  maxLineIndexBytes,
  maxRowsAsked,
  type PagedToHost,
  type PagedToWebview,
} from '../shared/protocol';
import {
  lineStartsIn,
  readBudgetBytes,
  rowsBefore,
  rowsFrom,
  rowStartAt,
} from './textRows';

export const findProgressEvery = 150;

export function inspectBuffer(
  bytes: Buffer,
  fallbackEncoding?: TextEncoding,
): {
  readonly size: number;
  readonly binary: boolean;
  readonly detected: TextEncoding | undefined;
} {
  const first = bytes.subarray(0, Math.min(utf8CheckBytes, bytes.length));
  const utf = byteOrderMarkOf(first) ?? utf16Order(first);
  const binary = utf === undefined && looksBinary(first);
  const detected =
    utf ??
    (binary || isUtf8(first, bytes.length <= first.length)
      ? undefined
      : fallbackEncoding);
  return { size: bytes.length, binary, detected };
}

function readFromBuffer(bytes: Buffer): ReadBytes {
  return (position, length) =>
    Promise.resolve(
      position >= bytes.length || length <= 0
        ? Buffer.alloc(0)
        : bytes.subarray(position, Math.min(bytes.length, position + length)),
    );
}

function readFromBufferYielding(bytes: Buffer): ReadBytes {
  let reads = 0;
  return async (position, length) => {
    if (reads > 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    reads += 1;
    return position >= bytes.length || length <= 0
      ? Buffer.alloc(0)
      : bytes.subarray(position, Math.min(bytes.length, position + length));
  };
}

export async function answerBufferRead(
  tab: string,
  bytes: Buffer,
  message: Exclude<
    PagedToHost,
    { readonly type: 'copyWhole' | 'findText' | 'stopFind' }
  >,
): Promise<PagedToWebview | undefined> {
  if (message.type === 'readBytes') {
    const { request, start, length } = message;
    if (
      !Number.isSafeInteger(request) ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      !Number.isInteger(length) ||
      length < 0 ||
      length > maxBytesAsked
    ) {
      return undefined;
    }
    const slice = await readFromBuffer(bytes)(start, length);
    return { type: 'bytes', tab, request, start, data: [...slice] };
  }
  if (message.type === 'readText') {
    const { request, encoding } = message;
    if (!Number.isSafeInteger(request) || !isTextEncoding(encoding)) {
      return undefined;
    }
    const text =
      bytes.length > maxColoredBytes
        ? undefined
        : new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes);
    const lineStarts =
      text !== undefined && encoding === 'utf-8' && text.includes('\ufffd')
        ? lineStartsIn(bytes, codingOf(encoding))
        : undefined;
    return {
      type: 'text',
      tab,
      request,
      text,
      ...(lineStarts !== undefined && { lineStarts }),
    };
  }
  if (message.type === 'readLineStarts') {
    const { request, encoding } = message;
    if (!Number.isSafeInteger(request) || !isTextEncoding(encoding)) {
      return undefined;
    }
    return {
      type: 'lineStarts',
      tab,
      request,
      size: bytes.length,
      starts:
        bytes.length > maxLineIndexBytes
          ? undefined
          : lineStartsIn(bytes, codingOf(encoding)),
    };
  }
  const { request, anchor, exact, before, after, least, encoding } = message;
  const counts = [before, after, least].every(
    (count) => Number.isInteger(count) && count >= 0 && count <= maxRowsAsked,
  );
  if (
    !Number.isSafeInteger(request) ||
    !Number.isSafeInteger(anchor) ||
    anchor < 0 ||
    typeof exact !== 'boolean' ||
    !isTextEncoding(encoding) ||
    !counts
  ) {
    return undefined;
  }
  const read = readFromBuffer(bytes);
  const size = bytes.length;
  const coding = codingOf(encoding);
  const start = exact
    ? Math.min(anchor, size)
    : await rowStartAt(read, Math.min(anchor, size), coding);
  const budget = {
    least,
    bytes: readBudgetBytes,
    floor: Math.ceil(least / 3),
  };
  const [earlier, later] = await Promise.all([
    rowsBefore(read, size, start, before, coding, budget),
    rowsFrom(read, size, start, after, coding, budget),
  ]);
  return {
    type: 'rows',
    tab,
    request,
    size,
    rows: [...earlier, ...later],
    anchorIndex: earlier.length,
  };
}

export async function findInBuffer(
  tab: string,
  bytes: Buffer,
  message: Extract<PagedToHost, { readonly type: 'findText' }>,
  signal: AbortSignal,
  patterns: PatternSearch,
  post: (reply: PagedToWebview) => void,
  tooSlow: () => void,
): Promise<void> {
  const { request, encoding, query, options } = message;
  if (
    !Number.isSafeInteger(request) ||
    !isTextEncoding(encoding) ||
    typeof query !== 'string' ||
    query.length > maxFindLength ||
    !isSearchOptions(options)
  ) {
    return;
  }
  let told = Date.now();
  const found = await findInFile(
    readFromBufferYielding(bytes),
    bytes.length,
    query,
    options,
    encoding,
    {
      signal,
      patterns,
      onChunk: (matches) => {
        if (Date.now() - told >= findProgressEvery) {
          told = Date.now();
          post({
            type: 'found',
            tab,
            request,
            matches: [...matches],
            capped: false,
            done: false,
          });
        }
      },
    },
  );
  if (signal.aborted || found === undefined) {
    return;
  }
  post({
    type: 'found',
    tab,
    request,
    matches: found.matches,
    capped: found.capped,
    done: true,
  });
  if (found.slow === true) {
    tooSlow();
  }
}
