import type { EditorState } from '@codemirror/state';
import type { KeptText } from '../../../components/cells/page/cellView';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { FindCount } from '../../../components/editing/page/find';
import type { EditorPlace } from '../../../components/editing/page/place';
import type { ImageZoom } from '../../../components/viewer/page/imageZoom';
import type { ViewMode } from '../../../components/viewer/page/keymap';
import type {
  PagedAsk,
  PagedBytesCache,
  PagedCache,
  PagedColorsCache,
  PagedFound,
  PagedRowsCache,
  PagedSelection,
  PagedSideways,
  PagedStream,
  PagedTextCache,
} from '../../../components/viewer/page/pagedTypes';
import type { ChipTexts } from '../../../lib/page/chipTexts';
import type { Size } from '../../../lib/shared/geometry';
import type { Search, SearchOptions } from '../../../lib/shared/searchOptions';
import type {
  AuthConfig,
  BodyKind,
  KeyValueRow,
  Method,
  MultipartRow,
  RawFormat,
  RequestDraft,
  RequestOptions,
} from '../shared/model';
import type {
  CopiedAs,
  HttpSessionView,
  HttpToWebview,
  RawEditorState,
  ResponseSummary,
} from '../shared/protocol';
import {
  defaultUiView,
  type HttpUiView,
  type LeftSection,
  type ResponseEncodingChoice,
  type RightSection,
} from './tabView';

export interface HeldBodyEditor {
  readonly state: EditorState;
  readonly place?: EditorPlace;
}

interface TabAsk {
  readonly tab: string;
  readonly count: number;
}

interface BodyStatus {
  readonly tab: string;
  readonly size: number;
  readonly chips: ChipTexts;
}

interface ResponseImageDimensions {
  readonly tab: string;
  readonly responseId: number;
  readonly size: Size;
}

export interface HttpStoreSource {
  readonly tab: string | undefined;
  readonly session: HttpSessionView | undefined;
  readonly closeBrackets: boolean;
  readonly uiViews: ReadonlyMap<string, HttpUiView>;
  readonly caches: ReadonlyMap<string, PagedCache>;
  readonly selections: ReadonlyMap<string, PagedSelection>;
  readonly imageZooms: ReadonlyMap<string, ImageZoom | undefined>;
  readonly imageDimensions: ResponseImageDimensions | undefined;
  readonly bodyStatus: BodyStatus | undefined;
  readonly bodyFindCount: FindCount | undefined;
  readonly bodyFindAsks: TabAsk | undefined;
  readonly bodyFormatAsks: number;
  readonly responseFindAsks: TabAsk | undefined;
  readonly allAsked: number;
}

export type HttpUiViewPatch = {
  readonly [K in keyof HttpUiView]?: HttpUiView[K] | undefined;
};

export interface HttpStoreActions {
  readonly receive: (message: HttpToWebview) => void;
  readonly keepTabs: () => void;
  readonly releaseTab: (tab: string) => string | undefined;
  readonly uiOf: (tab: string | undefined) => HttpUiView;
  readonly updateUi: (change: HttpUiViewPatch) => void;
  readonly setLeftSection: (section: LeftSection) => void;
  readonly setRightSection: (section: RightSection) => void;
  readonly setLeftShare: (share: number) => void;
  readonly setMethod: (method: Method) => void;
  readonly setUrl: (url: string) => void;
  readonly setParams: (params: readonly KeyValueRow[]) => void;
  readonly setHeaders: (headers: readonly KeyValueRow[]) => void;
  readonly setVariables: (variables: readonly KeyValueRow[]) => void;
  readonly setAuth: (auth: AuthConfig) => void;
  readonly chooseAuthKind: (kind: AuthConfig['kind']) => void;
  readonly setBodyKind: (kind: BodyKind) => void;
  readonly setRawFormat: (format: RawFormat) => void;
  readonly clearRawFile: () => void;
  readonly setUrlencodedRows: (rows: readonly KeyValueRow[]) => void;
  readonly setMultipartRows: (rows: readonly MultipartRow[]) => void;
  readonly chooseMultipartFile: (rowId: string) => void;
  readonly setOptions: (change: Partial<RequestOptions>) => void;
  readonly updateRawBody: (
    tab: string,
    rawText: string,
    rawEditor?: RawEditorState,
  ) => void;
  readonly sendRequest: () => void;
  readonly cancelRequest: () => void;
  readonly setPretty: (pretty: boolean) => void;
  readonly askBodyFind: (replacing?: boolean) => void;
  readonly askBodyFormat: () => void;
  readonly setBodyStatus: (status: BodyStatus | undefined) => void;
  readonly setBodyFindCount: (count: FindCount | undefined) => void;
  readonly heldBodyEditor: (tab: string) => HeldBodyEditor | undefined;
  readonly holdBodyEditor: (tab: string, held: HeldBodyEditor) => void;
  readonly rawEditorOf: (tab: string) => RawEditorState | undefined;
  readonly registerBodyFlush: (
    tab: string,
    flush: (force?: boolean) => void,
  ) => () => void;
  readonly askResponseFind: () => void;
  readonly selectAllResponse: () => void;
  readonly postPaged: (message: PagedAsk) => void;
  readonly listenPaged: (handler: (message: PagedStream) => void) => () => void;
  readonly copyWholeResponse: (as: CopiedAs, encoding: TextEncoding) => void;
  readonly readWholeResponseText: (
    tab: string,
    encoding: TextEncoding,
    onRead: (text: string, lineStarts?: readonly number[]) => void,
  ) => () => void;
  readonly findResponseText: (
    tab: string,
    encoding: TextEncoding,
    query: string,
    options: SearchOptions,
    onMatches: (update: {
      readonly matches: readonly {
        readonly start: number;
        readonly end: number;
      }[];
      readonly done: boolean;
    }) => void,
    raw?: boolean,
  ) => () => void;
  readonly keepResponseFind: (
    tab: string,
    change: {
      readonly search?: Search;
      readonly current?: number;
      readonly found?: PagedFound;
    },
  ) => void;
  readonly placeOfResponse: (tab: string) => number;
  readonly keepResponsePlace: (tab: string, byte: number) => void;
  readonly keepRows: (tab: string, rows: PagedRowsCache) => void;
  readonly keepText: (tab: string, text: PagedTextCache) => void;
  readonly keepColors: (tab: string, colors: PagedColorsCache) => void;
  readonly keepBytes: (tab: string, bytes: PagedBytesCache | undefined) => void;
  readonly keepSideways: (
    tab: string,
    sideways:
      PagedSideways | ((previous: PagedSideways | undefined) => PagedSideways),
  ) => void;
  readonly keepSelection: (
    tab: string,
    body: string,
    version: string | undefined,
    kept: KeptText | undefined,
  ) => void;
  readonly setImageZoom: (tab: string, zoom: ImageZoom | undefined) => void;
  readonly setImageShown: (tab: string, shown: number) => void;
  readonly setImageDimensions: (
    dimensions: ResponseImageDimensions | undefined,
  ) => void;
}

export type HttpStoreState = HttpStoreSource & HttpStoreActions;

export const httpStoreDefaults: HttpStoreSource = {
  tab: undefined,
  session: undefined,
  closeBrackets: true,
  uiViews: new Map(),
  caches: new Map(),
  selections: new Map(),
  imageZooms: new Map(),
  imageDimensions: undefined,
  bodyStatus: undefined,
  bodyFindCount: undefined,
  bodyFindAsks: undefined,
  bodyFormatAsks: 0,
  responseFindAsks: undefined,
  allAsked: 0,
};

export function shownSession(
  state: HttpStoreSource,
): HttpSessionView | undefined {
  return state.session !== undefined && state.session.tab === state.tab
    ? state.session
    : undefined;
}

export function shownDraft(state: HttpStoreSource): RequestDraft | undefined {
  return shownSession(state)?.draft;
}

export function shownUiView(state: HttpStoreSource): HttpUiView {
  return state.tab === undefined
    ? defaultUiView
    : (state.uiViews.get(state.tab) ?? defaultUiView);
}

export function effectiveResponseMode(
  chosen: ViewMode | undefined,
  response: ResponseSummary | undefined,
): ViewMode {
  if (response === undefined) {
    return 'text';
  }
  if (chosen === 'preview' && response.previewKind === 'image') {
    return 'preview';
  }
  if (chosen === 'hex' || chosen === 'text') {
    return chosen;
  }
  if (response.previewKind === 'image') {
    return 'preview';
  }
  return response.binary ? 'hex' : 'text';
}

export function effectiveResponseEncoding(
  choice: ResponseEncodingChoice | undefined,
  response: ResponseSummary | undefined,
): TextEncoding {
  if (response?.pretty === true) {
    return 'utf-8';
  }
  if (choice !== undefined && choice !== 'auto') {
    return choice;
  }
  return response?.detectedEncoding ?? 'utf-8';
}
