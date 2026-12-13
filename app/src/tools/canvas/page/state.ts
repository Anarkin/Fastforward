import type { Unit } from './grid';
import type { Cell } from './routes';
import type { KeptTyped } from '../../../lib/page/viewFocus';
import type { Sentence } from '../../../lib/shared/sentences';
import { noSearch, type Search } from '../../../lib/shared/searchOptions';
import type { Board } from '../shared/board';
import type {
  NodeFile,
  PlacedBox,
  BoardEdit,
  CanvasToWebview,
} from '../shared/protocol';
import type { Origin } from './pan';
import type { Caret } from './typing';

export type BoardShown =
  | {
      readonly file: string;
      readonly board: Board;
      readonly changed?: true;
      readonly newFile?: true;
    }
  | {
      readonly file: string;
      readonly error: Sentence;
    };

export type Placing = 'text' | 'group';

export interface Typing extends Caret {
  readonly id: string;
  readonly session: number;
  readonly scroll?: number;
  readonly scrollFree?: true;
}

export interface Coloring {
  readonly nodes: readonly string[];
  readonly edges: readonly string[];
  readonly typed?: KeptTyped;
}

export interface CanvasFind {
  readonly finding: boolean;
  readonly search: Search;
  readonly current: number;
}

export interface CanvasTab {
  readonly board?: BoardShown;
  readonly origin?: Origin;
  readonly scrolls?: ReadonlyMap<string, number>;
  readonly selection?: readonly string[];
  readonly typing?: Typing;
  readonly coloring?: Coloring;
  readonly askingChanged?: true;
  readonly find?: CanvasFind;
  readonly files?: Readonly<Record<string, NodeFile>>;
}

export interface CanvasSource {
  readonly tab: string | undefined;
  readonly file: string | undefined;
  readonly placing: Placing | undefined;
  readonly showGrid: boolean;
  readonly tabs: ReadonlyMap<string, CanvasTab>;
  readonly titles: ReadonlyMap<string, string>;
}

export interface CanvasActions {
  readonly receive: (message: CanvasToWebview) => void;
  readonly pan: (tab: string, origin: Origin) => void;
  readonly panHome: (tab: string) => void;
  readonly originOf: (tab: string) => Origin | undefined;
  readonly typingOf: (tab: string) => Typing | undefined;
  readonly select: (tab: string, ids: readonly string[]) => void;
  readonly selectedOf: (tab: string) => readonly string[];
  readonly place: (placing: Placing | undefined) => void;
  readonly startTyping: (
    tab: string,
    id: string,
    span?: { readonly anchor: number; readonly head: number },
  ) => void;
  readonly typed: (tab: string, caret: Caret) => void;
  readonly scrollTyped: (tab: string, scroll: number, free?: boolean) => void;
  readonly scrollNode: (tab: string, id: string, scroll: number) => void;
  readonly scrollsOf: (tab: string) => ReadonlyMap<string, number>;
  readonly stopTyping: (tab: string) => void;
  readonly edit: (tab: string, edit: BoardEdit) => void;
  readonly undo: (tab: string) => void;
  readonly redo: (tab: string) => void;
  readonly save: (
    tab: string,
    options?: { readonly overwriteChanged?: boolean },
  ) => void;
  readonly reload: (tab: string) => void;
  readonly answerChanged: (tab: string) => void;
  readonly toggleGrid: () => void;
  readonly askColor: (
    tab: string,
    ids: Pick<Coloring, 'nodes' | 'edges'>,
  ) => void;
  readonly dropFiles: (
    tab: string,
    files: readonly File[],
    box: PlacedBox,
  ) => void;
  readonly pasteOnBoard: (
    tab: string,
    text: string,
    at: Cell,
    unit: Unit,
  ) => boolean;
  readonly keepColorTyped: (tab: string, typed: KeptTyped) => void;
  readonly keepFind: (tab: string, find: Partial<CanvasFind>) => void;
  readonly findOf: (tab: string) => CanvasFind;
  readonly answerColor: (tab: string, color: string | undefined) => void;
  readonly keepTabs: () => void;
  readonly releaseTab: (tab: string) => string | undefined;
}

export type CanvasState = CanvasSource & CanvasActions;

const noneSelected: readonly string[] = [];

export const canvasDefaults: CanvasSource = {
  tab: undefined,
  file: undefined,
  placing: undefined,
  showGrid: false,
  tabs: new Map(),
  titles: new Map(),
};

export const noFind: CanvasFind = {
  finding: false,
  search: noSearch,
  current: 0,
};

const tabShown = (state: CanvasSource): CanvasTab | undefined =>
  state.tab === undefined ? undefined : state.tabs.get(state.tab);

export const findShown = (state: CanvasSource): CanvasFind =>
  tabShown(state)?.find ?? noFind;

export const coloringShown = (state: CanvasSource): Coloring | undefined =>
  tabShown(state)?.coloring;

export const askingChangedShown = (state: CanvasSource): boolean =>
  tabShown(state)?.askingChanged === true;

export const originShown = (state: CanvasSource): Origin | undefined =>
  tabShown(state)?.origin;

export const boardShown = (state: CanvasSource): Board | undefined => {
  const shown = tabShown(state)?.board;
  return shown !== undefined && 'board' in shown ? shown.board : undefined;
};

export const errorShown = (state: CanvasSource): Sentence | undefined => {
  const shown = tabShown(state)?.board;
  return shown !== undefined && 'error' in shown ? shown.error : undefined;
};

export const unsavedShown = (state: CanvasSource): boolean => {
  const shown = tabShown(state)?.board;
  return (
    shown !== undefined &&
    'board' in shown &&
    (shown.changed === true || shown.newFile === true)
  );
};

export const filesShown = (
  state: CanvasSource,
): Readonly<Record<string, NodeFile>> | undefined => tabShown(state)?.files;

const noScrollsShown: ReadonlyMap<string, number> = new Map();

export const scrollsShown = (
  state: CanvasSource,
): ReadonlyMap<string, number> => tabShown(state)?.scrolls ?? noScrollsShown;

export const typingShown = (state: CanvasSource): Typing | undefined =>
  tabShown(state)?.typing;

export const selectedShown = (state: CanvasSource): readonly string[] =>
  tabShown(state)?.selection ?? noneSelected;
