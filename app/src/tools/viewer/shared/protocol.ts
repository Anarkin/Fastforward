import type { FileTabSize } from '../../../lib/shared/tabSize';
import type { ListedVersions } from '../../../components/versions/shared/versions';
import type { Search } from '../../../lib/shared/searchOptions';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  decoderSchema,
  filtered,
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

export const viewerToHostDecoder = tagged(
  'type',
  typed('compareVersions', { tab: text() }),
  typed('refresh', { tab: text() }),
  ...pagedToHostTypes,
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
      readonly type: 'pdfPlace';
      readonly tab: string;
      readonly request: number;
      readonly place?: PdfPlace;
    };

export type ViewerToWebviewOf<T extends ViewerToWebview['type']> = Extract<
  ViewerToWebview,
  { readonly type: T }
>;
