import type { ImageZoom } from '../../../components/viewer/page/imageZoom';
import type { Size } from '../../../lib/shared/geometry';
import type { PaintedView, PaintToWebview } from '../shared/protocol';
import type { TabView } from './tabView';

export interface TabEntry {
  readonly keptPainting?: PaintedView;
  readonly dimensions?: Size;
  readonly imageZoom?: ImageZoom;
  readonly tabView?: TabView;
}

export interface Source {
  readonly realSize: boolean;
  readonly tab: string | undefined;
  readonly file: string | undefined;
  readonly unsaved: boolean;
  readonly painting: PaintedView | undefined;
  readonly tabs: ReadonlyMap<string, TabEntry>;
}

export interface Actions {
  readonly receive: (message: PaintToWebview) => void;
  readonly setRealSize: (realSize: boolean) => void;
  readonly saveToFolder: () => void;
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
};
