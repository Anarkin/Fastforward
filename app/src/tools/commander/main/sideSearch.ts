import * as path from 'node:path';
import { reasonOf } from '../../../lib/main/reasons';
import { usesPattern } from '../../../lib/shared/searchOptions';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { postTool, type Page } from '../../../shell/main/toolContract';
import { folderKey } from '../shared/paths';
import type { CommanderToHost, Entry, FlatFolder } from '../shared/protocol';
import {
  validFileSearch,
  type FileSearch,
  type SearchProgress,
} from '../shared/search';
import type { RenamePair } from '../shared/changeFiles';
import { remapperOf } from '../shared/renamePlan';
import type { Side } from '../shared/sides';
import type { CommanderAccess } from './access';
import { fileContainsText } from './contentSearch';
import { folderIdOf } from './fileIds';
import {
  listingSearchWalker,
  type SearchPending,
  type SearchWalker,
} from './searchWalk';
import { inParts } from './sideFlat';
import {
  type ActiveSearch,
  type Listing,
  type Pane,
  type ShownPane,
  type Sides,
} from './sides';
import { flushThrottled } from './throttledFlush';
import { typedPath } from './typedPaths';

export type SideSearchAccess = Pick<
  CommanderAccess,
  | 'platform'
  | 'codePage'
  | 'settings'
  | 'home'
  | 'variable'
  | 'knownFolder'
  | 'streamed'
  | 'searchWalker'
  | 'patterns'
>;

export interface SideSearchHost {
  readonly listed: (
    folder: string,
  ) => Promise<{ readonly entries: readonly Entry[] }>;
  readonly postListing: (
    page: Page,
    tab: string,
    side: Side,
    pane: Pane,
    selected: string | undefined,
  ) => void;
  readonly list: (
    page: Page,
    tab: string,
    side: Side,
    folder: string,
    how: Listing,
  ) => Promise<void>;
  readonly endFlat: (pane: Pane) => void;
  readonly endSizing: (pane: Pane) => void;
  readonly endDuplicates: (pane: Pane) => void;
  readonly searchRead: (pane: Pane) => void;
  readonly refuse: (page: Page, message: Sentence) => void;
}

function sameProgress(
  one: SearchProgress | undefined,
  other: SearchProgress,
): boolean {
  return (
    one !== undefined &&
    one.reading === other.reading &&
    one.stopped === other.stopped &&
    one.folders === other.folders &&
    one.failed === other.failed &&
    one.matched === other.matched &&
    one.skippedOnline === other.skippedOnline
  );
}

function underAndName(key: string): {
  readonly under: string;
  readonly name: string;
} {
  const slash = Math.max(key.lastIndexOf('\\'), key.lastIndexOf('/'));
  return slash === -1
    ? { under: '', name: key }
    : { under: key.slice(0, slash + 1), name: key.slice(slash + 1) };
}

function sameOrUnder(
  candidate: string,
  target: string,
  platform: NodeJS.Platform,
): boolean {
  const one = folderKey(candidate, platform);
  const other = folderKey(target, platform);
  return one === other || one.startsWith(`${other}${path.sep}`);
}

export class SideSearch {
  private walks = 0;

  constructor(
    private readonly access: SideSearchAccess,
    private readonly sides: Sides,
    private readonly host: SideSearchHost,
  ) {}

  async search(
    page: Page,
    { tab, side, folder, search }: Extract<CommanderToHost, { type: 'search' }>,
  ): Promise<void> {
    let shown = this.sides.shownPane(page, tab, side);
    if (shown === undefined || !validFileSearch(search)) {
      return;
    }
    const trimmed = folder.trim();
    let target: string | undefined;
    if (trimmed === '' || trimmed === shown.pane.folder) {
      target = shown.pane.folder;
    } else {
      const initialFolder = shown.pane.folder;
      const initialAsked = shown.pane.asked;
      target = await typedPath(trimmed, initialFolder, {
        paths: path,
        platform: this.access.platform,
        home: this.access.home,
        variable: this.access.variable ?? (() => undefined),
        knownFolder: this.access.knownFolder,
      });
      shown = this.sides.shownPane(page, tab, side);
      if (
        shown === undefined ||
        shown.pane.folder !== initialFolder ||
        shown.pane.asked !== initialAsked
      ) {
        return;
      }
    }
    if (target === undefined) {
      return;
    }
    if (target !== shown.pane.folder) {
      await this.host.list(page, shown.tab, shown.side, target, 'visit');
      shown = this.sides.shownPane(page, tab, side);
      if (shown === undefined || shown.pane.folder !== target) {
        return;
      }
    }
    if (shown.pane.archive !== undefined && search.contents !== undefined) {
      this.host.refuse(page, strings.commander.searchContentsInArchive);
      return;
    }
    this.startSearch(page, shown, search);
  }

  startSearch(
    page: Page,
    { tab, side, pane }: ShownPane,
    query: FileSearch,
  ): void {
    this.endSearch(pane);
    this.host.endFlat(pane);
    this.host.endSizing(pane);
    this.host.endDuplicates(pane);
    const watching = this.sides.shown.get(page)?.watching;
    watching?.get(side)?.stop();
    watching?.delete(side);
    pane.opening?.abort();
    pane.asked++;
    pane.repositoriesAsked++;
    pane.repositories = new Set();
    const active: ActiveSearch = {
      walk: ++this.walks,
      query,
      items: new Map(),
      byFolder: new Map(),
      dirty: new Set(),
      controller: new AbortController(),
      progress: {
        reading: true,
        stopped: false,
        folders: 0,
        failed: 0,
        matched: 0,
        skippedOnline: 0,
      },
      told: undefined,
      flushing: undefined,
      flushed: 0,
    };
    pane.search = active;
    this.host.postListing(page, tab, side, pane, undefined);
    void this.run(tab, side, pane, active);
  }

  endSearch(pane: Pane): void {
    const { search } = pane;
    if (search !== undefined) {
      pane.search = undefined;
      search.controller.abort();
      clearTimeout(search.flushing);
    }
  }

  stopSearch(pane: Pane): void {
    const { search } = pane;
    if (search === undefined || !search.progress.reading) {
      return;
    }
    search.controller.abort();
    search.progress = {
      ...search.progress,
      reading: false,
      stopped: true,
    };
    clearTimeout(search.flushing);
    search.flushing = undefined;
    const owner = this.ownerOf(pane);
    if (owner !== undefined) {
      this.flushSearch(owner.tab, owner.side, search);
    }
  }

  resend(pane: Pane): void {
    const { search } = pane;
    if (search === undefined) {
      return;
    }
    for (const under of search.byFolder.keys()) {
      search.dirty.add(under);
    }
    search.told = undefined;
  }

  removeItems(
    tab: string,
    side: Side,
    pane: Pane,
    names: readonly string[],
  ): void {
    const { search } = pane;
    if (search === undefined || names.length === 0) {
      return;
    }
    const { platform } = this.access;
    const removedKeys: string[] = [];
    for (const key of search.items.keys()) {
      if (names.some((name) => sameOrUnder(key, name, platform))) {
        removedKeys.push(key);
      }
    }
    if (removedKeys.length === 0) {
      return;
    }
    for (const key of removedKeys) {
      search.items.delete(key);
      const { under, name } = underAndName(key);
      const list = search.byFolder.get(under);
      if (list !== undefined) {
        const left = list.filter((entry) => entry.name !== name);
        if (left.length === 0) {
          search.byFolder.delete(under);
        } else {
          search.byFolder.set(under, left);
        }
        search.dirty.add(under);
      }
    }
    search.progress = { ...search.progress, matched: search.items.size };
    this.flushSearch(tab, side, search);
  }

  renameItem(
    tab: string,
    side: Side,
    pane: Pane,
    from: string,
    to: string,
  ): void {
    const { search } = pane;
    if (search === undefined) {
      return;
    }
    const { under: fromUnder } = underAndName(from);
    const nextRoot = `${fromUnder}${to}`;
    const { platform } = this.access;
    const fromPrefix = `${folderKey(from, platform)}${path.sep}`;
    const moved: { readonly oldKey: string; readonly entry: Entry }[] = [];
    for (const [key, entry] of search.items) {
      if (
        folderKey(key, platform) === folderKey(from, platform) ||
        folderKey(key, platform).startsWith(fromPrefix)
      ) {
        moved.push({ oldKey: key, entry });
      }
    }
    if (moved.length === 0) {
      return;
    }
    for (const { oldKey, entry } of moved) {
      search.items.delete(oldKey);
      const { under: oldUnder, name: oldName } = underAndName(oldKey);
      const oldList = search.byFolder.get(oldUnder);
      if (oldList !== undefined) {
        const left = oldList.filter((each) => each.name !== oldName);
        if (left.length === 0) {
          search.byFolder.delete(oldUnder);
        } else {
          search.byFolder.set(oldUnder, left);
        }
        search.dirty.add(oldUnder);
      }
      const isSelf = folderKey(oldKey, platform) === folderKey(from, platform);
      const nextKey = isSelf
        ? nextRoot
        : `${nextRoot}${oldKey.slice(from.length)}`;
      const updated: Entry = isSelf ? { ...entry, name: to } : entry;
      const { under: nextUnder } = underAndName(nextKey);
      search.items.set(nextKey, updated);
      const nextList = search.byFolder.get(nextUnder) ?? [];
      nextList.push(updated);
      search.byFolder.set(nextUnder, nextList);
      search.dirty.add(nextUnder);
    }
    this.flushSearch(tab, side, search);
  }

  renameItems(
    tab: string,
    side: Side,
    pane: Pane,
    pairs: readonly RenamePair[],
  ): void {
    const { search } = pane;
    if (search === undefined || pairs.length === 0) {
      return;
    }
    const { platform } = this.access;
    const remapped: {
      readonly oldKey: string;
      readonly nextKey: string;
      readonly entry: Entry;
    }[] = [];
    const remap = remapperOf(pairs, platform);
    for (const [key, entry] of search.items) {
      const nextKey = remap(key);
      if (nextKey !== key) {
        remapped.push({ oldKey: key, nextKey, entry });
      }
    }
    if (remapped.length === 0) {
      return;
    }
    for (const { oldKey } of remapped) {
      search.items.delete(oldKey);
      const { under: oldUnder, name: oldName } = underAndName(oldKey);
      const oldList = search.byFolder.get(oldUnder);
      if (oldList !== undefined) {
        const left = oldList.filter((each) => each.name !== oldName);
        if (left.length === 0) {
          search.byFolder.delete(oldUnder);
        } else {
          search.byFolder.set(oldUnder, left);
        }
        search.dirty.add(oldUnder);
      }
    }
    for (const { nextKey, entry } of remapped) {
      const { under: nextUnder, name: nextName } = underAndName(nextKey);
      const updated: Entry = { ...entry, name: nextName };
      search.items.set(nextKey, updated);
      const nextList = search.byFolder.get(nextUnder) ?? [];
      nextList.push(updated);
      search.byFolder.set(nextUnder, nextList);
      search.dirty.add(nextUnder);
    }
    this.flushSearch(tab, side, search);
  }

  flushSearch(tab: string, side: Side, active: ActiveSearch): void {
    const pane = this.sides.panes.get(tab)?.[side];
    const shownIn = this.sides.pageShowing(tab);
    if (pane?.search !== active || shownIn === undefined) {
      return;
    }
    const folders: FlatFolder[] = [...active.dirty].map((under) => ({
      under,
      entries: active.byFolder.get(under) ?? [],
    }));
    active.dirty.clear();
    const { progress } = active;
    if (folders.length === 0 && sameProgress(active.told, progress)) {
      return;
    }
    active.told = progress;
    active.flushed = Date.now();
    for (const part of inParts(folders)) {
      postTool.commander(shownIn, {
        type: 'searchFiles',
        tab,
        side,
        folder: pane.folder,
        walk: active.walk,
        folders: part,
        progress,
      });
    }
    if (!progress.reading) {
      this.host.searchRead(pane);
    }
  }

  private ownerOf(
    pane: Pane,
  ): { readonly tab: string; readonly side: Side } | undefined {
    for (const [tab, panes] of this.sides.panes) {
      if (panes.left === pane) {
        return { tab, side: 'left' };
      }
      if (panes.right === pane) {
        return { tab, side: 'right' };
      }
    }
    return undefined;
  }

  private walkerFor(pane: Pane, query: FileSearch): SearchWalker {
    const patterned =
      usesPattern(query.names) ||
      (query.contents !== undefined && usesPattern(query.contents));
    if (
      pane.archive === undefined &&
      pane.elevated !== true &&
      !patterned &&
      this.access.searchWalker !== undefined
    ) {
      return this.access.searchWalker;
    }
    return listingSearchWalker(
      async (folder) => (await this.host.listed(folder)).entries,
      async (file, size, step, signal) => {
        const { contents, includeOnline } = step.search;
        if (contents === undefined) {
          return 'none';
        }
        if (!includeOnline && (await this.access.streamed?.(file)) === true) {
          return 'online';
        }
        return fileContainsText(file, size, contents, step.codePage, {
          signal,
          ...(this.access.patterns !== undefined && {
            patterns: this.access.patterns,
          }),
        });
      },
      pane.archive === undefined ? folderIdOf : undefined,
      this.access.patterns,
    );
  }

  private async run(
    tab: string,
    side: Side,
    pane: Pane,
    active: ActiveSearch,
  ): Promise<void> {
    const walker = this.walkerFor(pane, active.query);
    const codePage = await this.access.codePage().catch(() => 'utf-8' as const);
    let pending: readonly SearchPending[] = [{ under: '', hidden: false }];
    let interrupted = false;
    try {
      while (
        pending.length > 0 &&
        !active.controller.signal.aborted &&
        pane.search === active &&
        this.sides.panes.get(tab)?.[side] === pane
      ) {
        const stepped = await walker.walk(
          {
            root: pane.folder,
            pending,
            search: active.query,
            codePage,
          },
          active.controller.signal,
        );
        if (
          pane.search !== active ||
          this.sides.panes.get(tab)?.[side] !== pane
        ) {
          active.controller.abort();
          return;
        }
        for (const { under, entries } of stepped.folders) {
          if (entries.length === 0) {
            continue;
          }
          const kept = active.byFolder.get(under) ?? [];
          for (const entry of entries) {
            const key = `${under}${entry.name}`;
            if (!active.items.has(key)) {
              kept.push(entry);
            }
            active.items.set(key, entry);
          }
          active.byFolder.set(under, kept);
          active.dirty.add(under);
        }
        if (stepped.slow === true) {
          interrupted = true;
          const shownIn = this.sides.pageShowing(tab);
          if (shownIn !== undefined) {
            this.host.refuse(shownIn, strings.find.tooSlow);
          }
        }
        pending = stepped.slow === true ? [] : stepped.rest;
        active.progress = {
          reading:
            pending.length > 0 &&
            !interrupted &&
            !active.controller.signal.aborted,
          stopped: interrupted || active.controller.signal.aborted,
          folders: active.progress.folders + stepped.walked,
          failed: active.progress.failed + stepped.failed,
          matched: active.items.size,
          skippedOnline: active.progress.skippedOnline + stepped.skippedOnline,
        };
        flushThrottled(active, () => this.flushSearch(tab, side, active));
      }
    } catch (error) {
      if (pane.search !== active) {
        return;
      }
      interrupted = true;
      active.progress = {
        ...active.progress,
        failed: active.progress.failed + 1,
      };
      const shownIn = this.sides.pageShowing(tab);
      if (shownIn !== undefined) {
        this.host.refuse(
          shownIn,
          strings.commander.searchFailed(reasonOf(error)),
        );
      }
    }
    if (pane.search !== active) {
      return;
    }
    clearTimeout(active.flushing);
    active.flushing = undefined;
    active.progress = {
      ...active.progress,
      reading: false,
      stopped: interrupted || active.controller.signal.aborted,
      matched: active.items.size,
    };
    this.flushSearch(tab, side, active);
  }
}
