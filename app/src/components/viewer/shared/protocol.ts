import { strictSearchOptionsSchema } from '../../../lib/shared/searchOptions';
import type { Sentence } from '../../../lib/shared/sentences';
import {
  textEncodings,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import {
  count,
  flag,
  maybe,
  oneOf,
  tagged,
  text,
  typed,
  type Decoded,
} from '../../../lib/shared/schema';

export interface TextRow {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly cut?: true;
  readonly ending?: string;
  readonly opensText?: true;
}

export interface ByteRange {
  readonly start: number;
  readonly end: number;
}

export const maxRowsAsked = 1000;
export const maxFindLength = 1000;

export const wholeLineBytes = 64 * 1024;

export const rowBytes = 4096;

export const maxPreviewBytes = 1024 * 1024;

export const maxBytesAsked = 64 * 1024;

export const maxTextCopied = 50 * 1024 * 1024;

export const maxLineIndexBytes = 50 * 1024 * 1024;

export const maxBytesCopied = 16 * 1024 * 1024;

const copiedAs = ['text', 'hex', 'bytes'] as const;

export type CopiedAs = (typeof copiedAs)[number];

export const pagedEncodingSchema = oneOf(textEncodings);
export const pagedRequestIdSchema = count({ integer: true });
export const pagedNonNegativeInt = count({ min: 0, integer: true });
const pagedRowCountSchema = count({
  min: 0,
  max: maxRowsAsked,
  integer: true,
});

export const pagedToHostTypes = [
  typed('copyWhole', {
    tab: text(),
    as: oneOf(copiedAs),
    encoding: pagedEncodingSchema,
  }),
  typed('readBytes', {
    tab: text(),
    request: pagedRequestIdSchema,
    start: pagedNonNegativeInt,
    length: count({ min: 0, max: maxBytesAsked, integer: true }),
  }),
  typed('readText', {
    tab: text(),
    encoding: pagedEncodingSchema,
    request: pagedRequestIdSchema,
  }),
  typed('findText', {
    tab: text(),
    encoding: pagedEncodingSchema,
    query: text({ max: maxFindLength }),
    options: strictSearchOptionsSchema,
    request: pagedRequestIdSchema,
    raw: maybe(flag()),
  }),
  typed('stopFind', { tab: text(), request: pagedRequestIdSchema }),
  typed('readLineStarts', {
    tab: text(),
    encoding: pagedEncodingSchema,
    request: pagedRequestIdSchema,
  }),
  typed('readRows', {
    tab: text(),
    encoding: pagedEncodingSchema,
    request: pagedRequestIdSchema,
    anchor: pagedNonNegativeInt,
    exact: flag(),
    before: pagedRowCountSchema,
    after: pagedRowCountSchema,
    least: pagedRowCountSchema,
  }),
] as const;

export const pagedToHostDecoder = tagged('type', ...pagedToHostTypes);

export type PagedToHost = Decoded<typeof pagedToHostDecoder>;

export type PagedToWebview =
  | {
      readonly type: 'viewing';
      readonly tab: string;
      readonly size: number | undefined;
      readonly version?: string;
      readonly binary?: boolean;
      readonly hidden?: readonly boolean[];
      readonly detected?: TextEncoding;
      readonly error?: Sentence;
    }
  | {
      readonly type: 'bytes';
      readonly tab: string;
      readonly request: number;
      readonly start: number;
      readonly data: readonly number[];
    }
  | {
      readonly type: 'text';
      readonly tab: string;
      readonly request: number;
      readonly text: string | undefined;
      readonly lineStarts?: readonly number[];
    }
  | {
      readonly type: 'found';
      readonly tab: string;
      readonly request: number;
      readonly matches: readonly ByteRange[];
      readonly capped: boolean;
      readonly done: boolean;
    }
  | {
      readonly type: 'lineStarts';
      readonly tab: string;
      readonly request: number;
      readonly size: number;
      readonly starts: readonly number[] | undefined;
    }
  | {
      readonly type: 'rows';
      readonly tab: string;
      readonly request: number;
      readonly size: number;
      readonly rows: readonly TextRow[];
      readonly anchorIndex: number;
    };
