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

export interface BoardShown {
  readonly file: string;
  readonly board?: Board;
  readonly error?: Sentence;
  readonly changed?: true;
}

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

export interface CanvasSource {
  readonly tab: string | undefined;
  readonly file: string | undefined;
  readonly boards: ReadonlyMap<string, BoardShown>;
  readonly origins: ReadonlyMap<string, Origin>;
  readonly zooms: ReadonlyMap<string, number>;
  readonly scrolls: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly selections: ReadonlyMap<string, readonly string[]>;
  readonly placing: Placing | undefined;
  readonly typings: ReadonlyMap<string, Typing>;
  readonly colorings: ReadonlyMap<string, Coloring>;
  readonly finds: ReadonlyMap<string, CanvasFind>;
  readonly titles: ReadonlyMap<string, string>;
  readonly files: ReadonlyMap<string, Readonly<Record<string, NodeFile>>>;
}

export interface CanvasActions {
  readonly receive: (message: CanvasToWebview) => void;
  readonly pan: (tab: string, origin: Origin) => void;
  readonly panHome: (tab: string) => void;
  readonly zoom: (tab: string, step: number) => void;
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
  readonly save: (tab: string) => void;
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
  boards: new Map(),
  origins: new Map(),
  zooms: new Map(),
  scrolls: new Map(),
  selections: new Map(),
  placing: undefined,
  typings: new Map(),
  colorings: new Map(),
  finds: new Map(),
  titles: new Map(),
  files: new Map(),
};

export const noFind: CanvasFind = {
  finding: false,
  search: noSearch,
  current: 0,
};

export const findShown = (state: CanvasSource): CanvasFind =>
  (state.tab === undefined ? undefined : state.finds.get(state.tab)) ?? noFind;

export const coloringShown = (state: CanvasSource): Coloring | undefined =>
  state.tab === undefined ? undefined : state.colorings.get(state.tab);

export const zoomShown = (state: CanvasSource): number =>
  (state.tab === undefined ? undefined : state.zooms.get(state.tab)) ?? 0;

export const originShown = (state: CanvasSource): Origin | undefined =>
  state.tab === undefined ? undefined : state.origins.get(state.tab);

export const boardShown = (state: CanvasSource): BoardShown | undefined =>
  state.tab === undefined ? undefined : state.boards.get(state.tab);

export const filesShown = (
  state: CanvasSource,
): Readonly<Record<string, NodeFile>> | undefined =>
  state.tab === undefined ? undefined : state.files.get(state.tab);

const noScrollsShown: ReadonlyMap<string, number> = new Map();

export const scrollsShown = (
  state: CanvasSource,
): ReadonlyMap<string, number> =>
  (state.tab === undefined ? undefined : state.scrolls.get(state.tab)) ??
  noScrollsShown;

export const typingShown = (state: CanvasSource): Typing | undefined =>
  state.tab === undefined ? undefined : state.typings.get(state.tab);

export const selectedShown = (state: CanvasSource): readonly string[] =>
  (state.tab === undefined ? undefined : state.selections.get(state.tab)) ??
  noneSelected;
