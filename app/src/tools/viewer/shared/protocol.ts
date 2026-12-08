import type { FileTabSize } from '../../../lib/shared/tabSize';
import type { ListedVersions } from '../../../components/versions/shared/versions';
import type { Sentence } from '../../../lib/shared/sentences';
import {
  strictSearchOptionsSchema,
  type Search,
} from '../../../lib/shared/searchOptions';
import {
  textEncodings,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import {
  count,
  decoderSchema,
  filtered,
  flag,
  oneOf,
  optional,
  tagged,
  text,
  typed,
  type Decoded,
} from '../../../lib/shared/schema';
import { isPdfFingerprint, pdfPlaceOf, type PdfPlace } from './pdf';

export const viewVersion = 1;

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

const textEncodingSchema = oneOf(textEncodings);
const requestSchema = count({ integer: true });
const nonNegativeInt = count({ min: 0, integer: true });
const rowCountSchema = count({ min: 0, max: maxRowsAsked, integer: true });
const pdfFingerprintSchema = filtered(text(), isPdfFingerprint);
const pdfPlaceSchema = decoderSchema({ decode: pdfPlaceOf });

export const viewerToHostDecoder = tagged(
  'type',
  typed('compareVersions', { tab: text() }),
  typed('refresh', { tab: text() }),
  typed('copyWhole', {
    tab: text(),
    as: oneOf(copiedAs),
    encoding: textEncodingSchema,
  }),
  typed('readBytes', {
    tab: text(),
    request: requestSchema,
    start: nonNegativeInt,
    length: count({ min: 0, max: maxBytesAsked, integer: true }),
  }),
  typed('readText', {
    tab: text(),
    encoding: textEncodingSchema,
    request: requestSchema,
  }),
  typed('readPdfPlace', {
    tab: text(),
    fingerprint: pdfFingerprintSchema,
    request: requestSchema,
  }),
  typed('savePdfPlace', {
    tab: text(),
    fingerprint: pdfFingerprintSchema,
    place: pdfPlaceSchema,
  }),
  typed('findText', {
    tab: text(),
    encoding: textEncodingSchema,
    query: text({ max: maxFindLength }),
    options: strictSearchOptionsSchema,
    request: requestSchema,
  }),
  typed('stopFind', { tab: text(), request: requestSchema }),
  typed('readLineStarts', {
    tab: text(),
    encoding: textEncodingSchema,
    request: requestSchema,
  }),
  typed('readRows', {
    tab: text(),
    encoding: textEncodingSchema,
    request: requestSchema,
    anchor: nonNegativeInt,
    exact: flag(),
    before: rowCountSchema,
    after: rowCountSchema,
    least: rowCountSchema,
  }),
  typed('editTabSizeSource', { tab: text() }),
  typed('editViewed', {
    tab: text(),
    at: nonNegativeInt,
    encoding: optional(textEncodingSchema),
  }),
  typed('chooseVersion', { tab: text(), rev: optional(text()) }),
);

export type ViewerToHost = Decoded<typeof viewerToHostDecoder>;

export type ViewerToWebview =
  | {
      readonly type: 'show';
      readonly tab: string;
      readonly file: string;
      readonly version?: string;
      readonly at?: number;
      readonly encoding?: TextEncoding;
      readonly search?: Search;
    }
  | ({
      readonly type: 'versions';
      readonly tab: string;
    } & ListedVersions)
  | { readonly type: 'hide' }
  | { readonly type: 'closed'; readonly tab: string }
  | {
      readonly type: 'tabSize';
      readonly tab: string;
      readonly tabSize?: FileTabSize;
    }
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
    }
  | {
      readonly type: 'pdfPlace';
      readonly tab: string;
      readonly request: number;
      readonly place?: PdfPlace;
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

export type ViewerToWebviewOf<T extends ViewerToWebview['type']> = Extract<
  ViewerToWebview,
  { readonly type: T }
>;
