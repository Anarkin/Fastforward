import type { FileTabSize } from '../../../lib/shared/tabSize';
import type { Size } from '../../../lib/shared/geometry';
import type { Search, SearchOptions } from '../../../lib/shared/searchOptions';
import type { FindRange } from '../../../lib/shared/textMatches';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { EncodingChoice } from '../../../components/encodings/page/encodings';
import type { ByteRange, CopiedAs, ViewerToWebview } from '../shared/protocol';
import type { PdfPlace } from '../shared/pdf';
import type { ListedVersions } from '../../../components/versions/shared/versions';
import type { ViewMode } from './keymap';
import type { KeptViewer, ViewerTabView } from './tabParts';
import type { ImageZoom } from '../../../components/viewer/page/imageZoom';
import type { PdfZoom } from './pdfZoom';
import type { ToViewer, ViewerRequest, Viewing } from './viewing';

export interface ViewerChoices {
  readonly mode?: ViewMode | undefined;
  readonly encoding?: EncodingChoice | undefined;
  readonly language?: string | undefined;
}

export interface ViewerTab {
  readonly keptFile?: string;
  readonly keptVersion?: string | undefined;
  readonly versions?: ListedVersions;
  readonly keptViewed?: Viewing;
  readonly fileTabSize?: FileTabSize | undefined;
  readonly choices?: ViewerChoices;
  readonly tabView?: ViewerTabView;
  readonly place?: number;
  readonly cache?: Partial<KeptViewer>;
  readonly pdfZoom?: PdfZoom;
  readonly imageZoom?: ImageZoom;
  readonly imageDimensions?: Size;
  readonly suggestedSearch?: Search;
}

export interface ViewerSource {
  readonly tab: string | undefined;
  readonly file: string | undefined;
  readonly version: string | undefined;
  readonly viewed: Viewing | undefined;
  readonly tabs: ReadonlyMap<string, ViewerTab>;
  readonly anchors: ReadonlyMap<string, string>;
  readonly allAsked: number;
}

export interface ViewerActions {
  readonly receive: (message: ViewerToWebview) => void;
  readonly request: (message: ViewerRequest) => void;
  readonly listenViewer: (handler: (message: ToViewer) => void) => () => void;
  readonly findText: (
    tab: string,
    encoding: TextEncoding,
    query: string,
    options: SearchOptions,
    onFound: (found: {
      readonly matches: readonly ByteRange[];
      readonly done: boolean;
    }) => void,
  ) => () => void;
  readonly findMarkdown: (
    tab: string,
    texts: readonly string[],
    query: string,
    options: SearchOptions,
    onFound: (ranges: readonly (readonly FindRange[])[]) => void,
  ) => () => void;
  readonly readWholeText: (
    tab: string,
    encoding: TextEncoding,
    onText: (text: string, lineStarts?: readonly number[]) => void,
  ) => () => void;
  readonly readPdfPlace: (
    tab: string,
    fingerprint: string,
  ) => Promise<PdfPlace | undefined>;
  readonly keepPdfPlace: (
    tab: string,
    version: string,
    fingerprint: string,
    place: PdfPlace,
  ) => void;
  readonly flushPdfPlace: () => void;
  readonly keepPdfZoom: (tab: string, zoom: PdfZoom) => void;
  readonly keepImageZoom: (tab: string, change: ImageZoom) => void;
  readonly keepImageDimensions: (tab: string, size: Size) => void;
  readonly choose: (choices: Partial<ViewerChoices>) => void;
  readonly chooseVersion: (rev: string | undefined) => void;
  readonly editTabSizeSource: () => void;
  readonly compareVersions: () => void;
  readonly refresh: () => void;
  readonly selectAll: () => void;
  readonly copyWhole: (as: CopiedAs, encoding: TextEncoding) => void;
  readonly editViewed: (
    tab: string,
    at: number,
    encoding: TextEncoding | undefined,
  ) => void;
  readonly placeOf: (tab: string) => number;
  readonly keepPlace: (tab: string, byte: number) => void;
  readonly keptViewer: (tab: string) => KeptViewer;
  readonly keepViewer: (tab: string, change: Partial<KeptViewer>) => void;
  readonly consumeSuggestedSearch: (tab: string) => Search | undefined;
  readonly keepTabs: () => void;
  readonly releaseTab: (tab: string) => string | undefined;
  readonly aimAt: (document: string, anchor: string) => void;
  readonly anchored: (document: string) => void;
}

export type ViewerState = ViewerSource & ViewerActions;

export const viewerDefaults: ViewerSource = {
  tab: undefined,
  file: undefined,
  version: undefined,
  viewed: undefined,
  tabs: new Map(),
  anchors: new Map(),
  allAsked: 0,
};

const noChoices: ViewerChoices = {};

export function choicesOf(state: ViewerSource): ViewerChoices {
  return state.tab === undefined
    ? noChoices
    : (state.tabs.get(state.tab)?.choices ?? noChoices);
}
