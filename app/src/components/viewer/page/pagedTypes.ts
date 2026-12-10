import type {
  KeptText,
  TextSelection,
} from '../../../components/cells/page/cellView';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { Search, SearchOptions } from '../../../lib/shared/searchOptions';
import type { Sentence } from '../../../lib/shared/sentences';
import type { MatchesFound } from '../../../lib/shared/textMatches';
import type {
  ByteRange,
  CopiedAs,
  PagedToHost,
  PagedToWebview,
  TextRow,
} from '../shared/protocol';
import type { ColoredText, WholeText } from './textColors';

export interface PagedViewing {
  readonly tab: string;
  readonly size: number | undefined;
  readonly version?: string;
  readonly binary?: boolean;
  readonly hidden?: readonly boolean[];
  readonly detected?: TextEncoding;
  readonly error?: Sentence;
}

export interface PagedFound extends Search {
  readonly encoding: TextEncoding;
  readonly version: string | undefined;
  readonly matches: readonly ByteRange[];
  readonly done: boolean;
}

export interface PagedRowsCache {
  readonly encoding: TextEncoding;
  readonly version: string | undefined;
  readonly rows: readonly TextRow[];
  readonly top: { readonly index: number; readonly from: number };
}

export interface PagedTextCache {
  readonly encoding: TextEncoding;
  readonly version: string | undefined;
  readonly text: WholeText;
}

export interface PagedColorsCache {
  readonly language: string;
  readonly whole: WholeText;
  readonly colored: ColoredText;
  readonly done: boolean;
}

export interface PagedBytesCache {
  readonly version: string | undefined;
  readonly start: number;
  readonly data: readonly number[];
  readonly asked: number;
}

export interface PagedSideways {
  readonly body: string;
  readonly left: number;
  readonly column: number;
}

export interface PagedSelection {
  readonly body: string;
  readonly version?: string;
  readonly anchor: TextSelection['anchor'];
  readonly focus: TextSelection['focus'];
  readonly text: string;
}

const mostPagedSelectionText = 64 * 1024;

export function keptPagedSelectionOf(
  kept: PagedSelection | undefined,
  body: string,
  version: string | undefined,
): KeptText | undefined {
  return kept === undefined || kept.body !== body || kept.version !== version
    ? undefined
    : {
        selection: { anchor: kept.anchor, focus: kept.focus },
        text: kept.text,
      };
}

export function pagedSelectionKept(
  kept: KeptText | undefined,
  body: string,
  version: string | undefined,
): PagedSelection | undefined {
  return kept === undefined || kept.text.length > mostPagedSelectionText
    ? undefined
    : {
        body,
        ...(version !== undefined && { version }),
        anchor: kept.selection.anchor,
        focus: kept.selection.focus,
        text: kept.text,
      };
}

export interface ViewerFind {
  readonly query: string;
  readonly options: SearchOptions;
  readonly matches: readonly ByteRange[];
  readonly current: ByteRange | undefined;
  readonly jump: number;
}

export interface ViewerSearch {
  readonly query: string;
  readonly options: SearchOptions;
  readonly found: MatchesFound;
  readonly search: (query: string) => void;
  readonly choose: (options: SearchOptions) => void;
  readonly searchFor: (search: Search) => void;
  readonly step: (by: 1 | -1) => void;
}

export type PagedAsk = Extract<
  PagedToHost,
  { readonly type: 'readText' | 'readRows' | 'readBytes' | 'readLineStarts' }
>;

export type PagedStream = Exclude<PagedToWebview, { readonly type: 'viewing' }>;

export interface PagedCache {
  readonly found?: PagedFound;
  readonly rows?: PagedRowsCache;
  readonly text?: PagedTextCache;
  readonly colors?: PagedColorsCache;
  readonly bytes?: PagedBytesCache;
}

export type PagedCopyWhole = (as: CopiedAs, encoding: TextEncoding) => void;
