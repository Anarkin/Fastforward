import type { FileTabSize } from '../../../lib/shared/tabSize';
import type { ListedVersions } from '../../../components/versions/shared/versions';
import {
  strictSearchOptionsSchema,
  type Search,
} from '../../../lib/shared/searchOptions';
import type { FindRange } from '../../../lib/shared/textMatches';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  decoderSchema,
  filtered,
  list,
  optional,
  tagged,
  text,
  typed,
  type Decoded,
} from '../../../lib/shared/schema';
import {
  maxBytesAsked,
  maxBytesCopied,
  maxFindLength,
  maxLineIndexBytes,
  maxPreviewBytes,
  maxRowsAsked,
  maxTextCopied,
  pagedEncodingSchema,
  pagedNonNegativeInt,
  pagedRequestIdSchema,
  pagedToHostTypes,
  rowBytes,
  wholeLineBytes,
  type ByteRange,
  type CopiedAs,
  type PagedToWebview,
  type TextRow,
} from '../../../components/viewer/shared/protocol';
import { isPdfFingerprint, pdfPlaceOf, type PdfPlace } from './pdf';

export {
  maxBytesAsked,
  maxBytesCopied,
  maxFindLength,
  maxLineIndexBytes,
  maxPreviewBytes,
  maxRowsAsked,
  maxTextCopied,
  rowBytes,
  wholeLineBytes,
  type ByteRange,
  type CopiedAs,
  type TextRow,
};

export const viewVersion = 1;

const pdfFingerprintSchema = filtered(text(), isPdfFingerprint);
const pdfPlaceSchema = decoderSchema({ decode: pdfPlaceOf });

const maxMarkdownFindParts = maxPreviewBytes + 1;

export const maxMarkdownFindBytes = maxPreviewBytes * 4;

export function withinMarkdownFindBudget(texts: readonly string[]): boolean {
  if (texts.length > maxMarkdownFindParts) {
    return false;
  }
  let total = 0;
  for (const part of texts) {
    total += part.length;
    if (total > maxMarkdownFindBytes) {
      return false;
    }
  }
  return true;
}

const markdownTextsSchema = filtered(
  list(text({ max: maxMarkdownFindBytes }), {
    max: maxMarkdownFindParts,
    whole: true,
  }),
  withinMarkdownFindBudget,
);

export const viewerToHostDecoder = tagged(
  'type',
  typed('compareVersions', { tab: text() }),
  typed('refresh', { tab: text() }),
  ...pagedToHostTypes,
  typed('findMarkdown', {
    tab: text(),
    request: pagedRequestIdSchema,
    texts: markdownTextsSchema,
    query: text({ max: maxFindLength }),
    options: strictSearchOptionsSchema,
  }),
  typed('readPdfPlace', {
    tab: text(),
    fingerprint: pdfFingerprintSchema,
    request: pagedRequestIdSchema,
  }),
  typed('savePdfPlace', {
    tab: text(),
    version: text(),
    fingerprint: pdfFingerprintSchema,
    place: pdfPlaceSchema,
  }),
  typed('editTabSizeSource', { tab: text() }),
  typed('editViewed', {
    tab: text(),
    at: pagedNonNegativeInt,
    encoding: optional(pagedEncodingSchema),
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
  | PagedToWebview
  | {
      readonly type: 'foundMarkdown';
      readonly tab: string;
      readonly request: number;
      readonly ranges: readonly (readonly FindRange[])[];
      readonly slow?: boolean;
    }
  | {
      readonly type: 'pdfPlace';
      readonly tab: string;
      readonly request: number;
      readonly place?: PdfPlace;
    };

export type ViewerToWebviewOf<T extends ViewerToWebview['type']> = Extract<
  ViewerToWebview,
  { readonly type: T }
>;
