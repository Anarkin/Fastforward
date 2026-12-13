import type { ImageZoom } from '../../../components/viewer/page/imageZoom';
import type { Size } from '../../../lib/shared/geometry';
import type { PaintFont, PaintObject, PaintToolKind } from '../shared/objects';
import {
  defaultPaintPrefs,
  type PaintPrefs,
  type PaintStrokePrefs,
  type PaintTextPrefs,
} from '../shared/prefs';
import type { PaintedView, PaintToWebview } from '../shared/protocol';
import type { HistoryState } from './history';
import type { TabView } from './tabView';

export type TabRenderer = (
  mimeType: string,
  objects?: readonly PaintObject[],
) => Promise<Uint8Array | undefined>;

export interface TabEntry {
  readonly keptPainting?: PaintedView;
  readonly dimensions?: Size;
  readonly imageZoom?: ImageZoom;
  readonly tabView?: TabView;
  readonly history?: HistoryState;
  readonly savedRevision?: number;
  readonly draftDirty?: boolean;
  readonly selectedId?: string | undefined;
  readonly editingTextId?: string | undefined;
}

export interface Source {
  readonly realSize: boolean;
  readonly tab: string | undefined;
  readonly file: string | undefined;
  readonly unsaved: boolean;
  readonly painting: PaintedView | undefined;
  readonly tabs: ReadonlyMap<string, TabEntry>;
  readonly tool: PaintToolKind;
  readonly pencil: PaintStrokePrefs;
  readonly text: PaintTextPrefs;
  readonly rectangle: PaintStrokePrefs;
  readonly clipboardObject: PaintObject | undefined;
}

export interface Actions {
  readonly receive: (message: PaintToWebview) => void;
  readonly setRealSize: (realSize: boolean) => void;
  readonly setTool: (tool: PaintToolKind) => void;
  readonly setColor: (color: string) => void;
  readonly setStrokeWidth: (width: number) => void;
  readonly setFont: (font: PaintFont) => void;
  readonly setFontSizeEm: (sizeEm: number) => void;
  readonly selectObject: (id: string | undefined) => void;
  readonly beginEditText: (id: string) => void;
  readonly endEditText: () => void;
  readonly addObject: (
    object: PaintObject,
    options?: { readonly editText?: boolean; readonly tab?: string },
  ) => void;
  readonly updateObjectLive: (
    id: string,
    update: (object: PaintObject) => PaintObject,
    targetTab?: string,
  ) => void;
  readonly commitFromBase: (
    baseObjects: readonly PaintObject[],
    nextObjects: readonly PaintObject[],
    options?: {
      readonly selectedId?: string | undefined;
      readonly editingTextId?: string | undefined;
      readonly tab?: string;
    },
  ) => void;
  readonly commitObjectChange: (
    id: string,
    update: (object: PaintObject) => PaintObject,
  ) => void;
  readonly updateEditingText: (id: string, text: string) => void;
  readonly deleteSelected: () => void;
  readonly copySelectedObject: () => boolean;
  readonly pasteObject: () => boolean;
  readonly requestPaste: (x?: number, y?: number) => void;
  readonly nudgeSelected: (dx: number, dy: number) => boolean;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  readonly registerRenderer: (tab: string, renderer: TabRenderer) => () => void;
  readonly renderActive: (mimeType: string) => Promise<Uint8Array | undefined>;
  readonly save: (
    bytes?: Uint8Array,
    revision?: number,
    targetTab?: string,
  ) => void;
  readonly saveToFolder: (
    bytes?: Uint8Array,
    revision?: number,
    targetTab?: string,
  ) => void;
  readonly copyImage: (png?: Uint8Array, targetTab?: string) => void;
  readonly refresh: () => void;
  readonly keepDimensions: (tab: string, size: Size) => void;
  readonly keepImageZoom: (tab: string, change: ImageZoom) => void;
  readonly keptView: (tab: string) => TabView;
  readonly keepView: (tab: string, change: Partial<TabView>) => void;
  readonly keepTabs: () => void;
  readonly releaseTab: (tab: string) => string | undefined;
}

export type State = Source & Actions;

export const defaults: Source = {
  realSize: false,
  tab: undefined,
  file: undefined,
  unsaved: false,
  painting: undefined,
  tabs: new Map(),
  tool: defaultPaintPrefs.tool,
  pencil: defaultPaintPrefs.pencil,
  text: defaultPaintPrefs.text,
  rectangle: defaultPaintPrefs.rectangle,
  clipboardObject: undefined,
};

export function prefsOf(state: Source): PaintPrefs {
  return {
    tool: state.tool,
    pencil: state.pencil,
    text: state.text,
    rectangle: state.rectangle,
  };
}
