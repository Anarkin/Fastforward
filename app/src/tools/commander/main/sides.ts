import { isLocalShare, shareServerOf } from '../../../lib/main/paths';
import type { Page } from '../../../shell/main/toolContract';
import { type Entry, type FlatProgress } from '../shared/protocol';
import type { FileSearch, SearchProgress } from '../shared/search';
import { isSide, sides, type Side } from '../shared/sides';
import type { FlatTree } from './flatTree';
import type { Duplicates } from './duplicates';
import type { ElevatedFileSystem } from './elevated';
import type { FolderSizes } from './folderSizes';

export interface Duplicating {
  readonly look: number;
  readonly duplicates: Duplicates;
  flushing: NodeJS.Timeout | undefined;
  flushed: number;
}

export interface Flat {
  readonly walk: number;
  readonly tree: FlatTree;
  stopWatching: () => void;
  shownOn?: Page | undefined;
  told: FlatProgress | undefined;
  flushing: NodeJS.Timeout | undefined;
  flushed: number;
}

export interface ActiveSearch {
  readonly walk: number;
  readonly query: FileSearch;
  readonly items: Map<string, Entry>;
  readonly byFolder: Map<string, Entry[]>;
  readonly dirty: Set<string>;
  readonly controller: AbortController;
  progress: SearchProgress;
  told: SearchProgress | undefined;
  flushing: NodeJS.Timeout | undefined;
  flushed: number;
}

export interface Sizing {
  readonly sizes: FolderSizes;
  flushing: NodeJS.Timeout | undefined;
  flushed: number;
}

export interface Pane {
  folder: string;
  flat?: Flat | undefined;
  search?: ActiveSearch | undefined;
  sizing?: Sizing | undefined;
  duplicates?: Duplicating | undefined;
  hidden?: readonly boolean[] | undefined;
  entries: readonly Entry[] | undefined;
  asked: number;
  landed: number;
  history: readonly string[];
  at: number;
  denied?: string | undefined;
  elevated?: boolean | undefined;
  archive?: string | undefined;
  opening?: AbortController | undefined;
  reading?: Promise<void> | undefined;
  readonly pending: Map<symbol, string>;
  readonly readingStops: Set<() => void>;
  binOff?: boolean | undefined;
  repositories: ReadonlySet<string>;
  repositoriesAsked: number;
  looked?:
    | {
        readonly folder: string;
        readonly folders: ReadonlyMap<string, number | undefined>;
      }
    | undefined;
}

export function newPane(folder: string): Pane {
  return {
    folder,
    entries: undefined,
    asked: 0,
    landed: 0,
    history: [folder],
    at: 0,
    pending: new Map(),
    readingStops: new Set(),
    repositories: new Set(),
    repositoriesAsked: 0,
  };
}

export type Panes = Record<Side, Pane> & { active: Side };

export interface ShownPane {
  readonly tab: string;
  readonly side: Side;
  readonly pane: Pane;
}

interface Watched {
  readonly folder: string;
  readonly elevated: ElevatedFileSystem | undefined;
  readonly stop: () => void;
}

interface Showing {
  readonly tab: string;
  readonly watching: Map<Side, Watched>;
}

export class Sides {
  readonly shown = new Map<Page, Showing>();
  readonly panes = new Map<string, Panes>();

  shownPane(page: Page, tab: unknown, side: unknown): ShownPane | undefined {
    const shown = this.shown.get(page)?.tab;
    if (shown === undefined || shown !== tab || !isSide(side)) {
      return undefined;
    }
    const pane = this.panes.get(shown)?.[side];
    return pane && { tab: shown, side, pane };
  }

  namingPane(
    page: Page,
    tab: unknown,
    side: unknown,
    folder: unknown,
  ): ShownPane | undefined {
    const shown = this.shownPane(page, tab, side);
    return shown?.pane.folder === folder ? shown : undefined;
  }

  diskPane(
    page: Page,
    tab: unknown,
    side: unknown,
    folder: unknown,
  ): ShownPane | undefined {
    const shown = this.namingPane(page, tab, side, folder);
    return shown?.pane.archive === undefined ? shown : undefined;
  }

  pageShowing(tab: string): Page | undefined {
    for (const [page, showing] of this.shown) {
      if (showing.tab === tab) {
        return page;
      }
    }
    return undefined;
  }

  allPanes(): Pane[] {
    return [...this.panes.values()].flatMap((panes) =>
      sides.map((side) => panes[side]),
    );
  }

  allowsShare(server: string): boolean {
    if (isLocalShare(server)) {
      return true;
    }
    for (const pane of this.allPanes()) {
      if (
        shareServerOf(pane.folder) === server ||
        (pane.archive !== undefined && shareServerOf(pane.archive) === server)
      ) {
        return true;
      }
    }
    return false;
  }

  stopShowing(page: Page): void {
    const showing = this.shown.get(page);
    if (showing === undefined) {
      return;
    }
    this.shown.delete(page);
    for (const { stop } of showing.watching.values()) {
      stop();
    }
    showing.watching.clear();
  }
}

export type Listing = 'visit' | 'show' | 'refresh' | { readonly at: number };
