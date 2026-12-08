import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import type { Page, ShellAccess } from '../../../shell/main/toolContract';
import {
  maxRecentRenameConfigs,
  renameConfigSchema,
  sameRenameConfig,
  type ChangeFileInfo,
  type RenameConfig,
  type RenamePair,
} from '../shared/changeFiles';
import { isMediaFile, mediaWriteKind } from '../shared/mediaTypes';
import { nameProblem } from '../shared/names';
import { folderKey } from '../shared/paths';
import {
  isSafeRelative,
  relativeBaseOf,
  relativeDirOf,
  remapRelative,
} from '../shared/renamePlan';
import { sides as bothSides, type Side } from '../shared/sides';
import { readFileFlags } from './fileFlags';
import type { MediaMetadataAccess } from './mediaMetadata';
import type { Listing, Pane, Sides } from './sides';

export interface ChangePaneRefresher {
  readonly shell: () => ShellAccess;
  readonly list: (
    page: Page,
    tab: string,
    side: Side,
    folder: string,
    how: Listing,
    fallback?: string,
    selecting?: string,
  ) => Promise<void>;
  readonly renameSearched: (
    tab: string,
    side: Side,
    pane: Pane,
    pairs: readonly RenamePair[],
  ) => void;
}

export const recentStoreKey = 'recentRenames';

export function decodeRecent(raw: unknown): RenameConfig[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: RenameConfig[] = [];
  for (const item of raw) {
    const decoded = renameConfigSchema.decode(item);
    if (decoded !== undefined) {
      out.push(decoded);
    }
  }
  return out.slice(0, maxRecentRenameConfigs);
}

export function nextRecentRenames(
  raw: unknown,
  config: RenameConfig,
): RenameConfig[] {
  const existing = decodeRecent(raw);
  return [
    config,
    ...existing.filter((entry) => !sameRenameConfig(entry, config)),
  ].slice(0, maxRecentRenameConfigs);
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function targetCollisionKey(
  relative: string,
  platform: NodeJS.Platform,
): string {
  const unified =
    platform === 'win32' ? relative.replaceAll('\\', '/') : relative;
  return platform === 'win32' || platform === 'darwin'
    ? unified.normalize('NFC').toLowerCase()
    : unified;
}

export function validateRenamePairs(
  items: readonly ChangeFileInfo[],
  pairs: readonly RenamePair[],
  platform: NodeJS.Platform,
): RenamePair[] | undefined {
  const known = new Set(items.map((item) => item.relative));
  const seenFrom = new Set<string>();
  const seenTargets = new Set<string>();
  const validPairs: RenamePair[] = [];
  for (const pair of pairs) {
    if (
      !known.has(pair.from) ||
      seenFrom.has(pair.from) ||
      !isSafeRelative(pair.from, platform) ||
      !isSafeRelative(pair.to, platform)
    ) {
      continue;
    }
    if (
      relativeDirOf(pair.from, platform) !== relativeDirOf(pair.to, platform)
    ) {
      continue;
    }
    const nextName = relativeBaseOf(pair.to, platform);
    if (nameProblem(nextName, platform) !== undefined) {
      continue;
    }
    const targetKey = targetCollisionKey(pair.to, platform);
    if (seenTargets.has(targetKey)) {
      return undefined;
    }
    seenFrom.add(pair.from);
    seenTargets.add(targetKey);
    validPairs.push(pair);
  }
  return validPairs;
}

export function remapSessionItems(
  items: readonly ChangeFileInfo[],
  completed: readonly RenamePair[],
  platform: NodeJS.Platform,
): ChangeFileInfo[] {
  return items.map((item) => {
    const next = remapRelative(item.relative, completed, platform);
    return next === item.relative
      ? item
      : {
          ...item,
          relative: next,
          name: relativeBaseOf(next, platform),
        };
  });
}

export function orderedSessionItems(
  items: readonly ChangeFileInfo[],
  relatives: readonly string[],
): ChangeFileInfo[] {
  const byRelative = new Map(items.map((item) => [item.relative, item]));
  const seen = new Set<string>();
  const out: ChangeFileInfo[] = [];
  for (const relative of relatives) {
    if (seen.has(relative)) {
      continue;
    }
    const item = byRelative.get(relative);
    if (item !== undefined) {
      seen.add(relative);
      out.push(item);
    }
  }
  return out;
}

export async function inspectChangeFile(
  folder: string,
  relative: string,
  platform: NodeJS.Platform,
): Promise<ChangeFileInfo> {
  const full = path.join(folder, relative);
  const name = relativeBaseOf(relative, platform);
  const [stat, flags] = await Promise.all([
    fs.promises.lstat(full).catch(() => undefined),
    readFileFlags(full, platform).catch(() => undefined),
  ]);
  const isFolder = stat?.isDirectory() === true;
  return {
    relative,
    name,
    folder: isFolder,
    ...(stat !== undefined && !isFolder && { size: stat.size }),
    ...(stat !== undefined && {
      modified: stat.mtimeMs,
      ...(stat.birthtimeMs > 0 && { created: stat.birthtimeMs }),
    }),
    ...(!isFolder && {
      media: { writeKind: mediaWriteKind(name) },
    }),
    ...(flags !== undefined && { flags }),
  };
}

export async function refreshInspectedItems(
  folder: string,
  items: readonly ChangeFileInfo[],
  touched: readonly string[],
  reloadMedia: boolean,
  platform: NodeJS.Platform,
  mediaMetadata: MediaMetadataAccess | undefined,
): Promise<ChangeFileInfo[]> {
  const touchedSet = new Set(touched);
  const refreshed = await Promise.all(
    items.map(async (item) => {
      if (!touchedSet.has(item.relative)) {
        return item;
      }
      const fresh = await inspectChangeFile(folder, item.relative, platform);
      return {
        ...fresh,
        ...(item.media !== undefined && !reloadMedia && { media: item.media }),
      };
    }),
  );
  if (!reloadMedia || mediaMetadata === undefined) {
    return refreshed;
  }
  const mediaPaths = touched
    .map((relative) => ({
      relative,
      full: path.join(folder, relative),
    }))
    .filter(({ relative }) => isMediaFile(relativeBaseOf(relative, platform)));
  if (mediaPaths.length === 0) {
    return refreshed;
  }
  const read = await mediaMetadata
    .read(mediaPaths.map((entry) => entry.full))
    .catch(() => undefined);
  if (read === undefined) {
    return refreshed;
  }
  return refreshed.map((item) => {
    const info = read.get(path.join(folder, item.relative));
    return info === undefined ? item : { ...item, media: info };
  });
}

export function refreshRenamedPanes(
  sides: Sides,
  host: ChangePaneRefresher,
  platform: NodeJS.Platform,
  folder: string,
  completed: readonly RenamePair[],
): void {
  const key = (each: string) => folderKey(each, platform);
  const targetKey = key(folder);
  for (const [shownPage, showing] of sides.shown) {
    const panes = sides.panes.get(showing.tab);
    if (panes === undefined) {
      continue;
    }
    for (const side of bothSides) {
      const pane = panes[side];
      if (key(pane.folder) !== targetKey || pane.archive !== undefined) {
        continue;
      }
      if (pane.flat !== undefined) {
        for (const pair of completed) {
          pane.flat.tree.changed(pair.from);
          pane.flat.tree.changed(pair.to);
        }
      } else if (pane.search !== undefined) {
        host.renameSearched(showing.tab, side, pane, completed);
      } else {
        void host
          .shell()
          .track(
            host.list(
              shownPage,
              showing.tab,
              side,
              pane.folder,
              'show',
              undefined,
              completed.at(-1)?.to,
            ),
          );
      }
    }
  }
}

export function refreshTouchedPanes(
  sides: Sides,
  host: ChangePaneRefresher,
  platform: NodeJS.Platform,
  folder: string,
  touched: readonly string[],
): void {
  const key = (each: string) => folderKey(each, platform);
  const targetKey = key(folder);
  for (const [shownPage, showing] of sides.shown) {
    const panes = sides.panes.get(showing.tab);
    if (panes === undefined) {
      continue;
    }
    for (const side of bothSides) {
      const pane = panes[side];
      if (key(pane.folder) !== targetKey || pane.archive !== undefined) {
        continue;
      }
      if (pane.flat !== undefined) {
        for (const relative of touched) {
          pane.flat.tree.changed(relative);
        }
      } else if (pane.search === undefined) {
        void host
          .shell()
          .track(host.list(shownPage, showing.tab, side, pane.folder, 'show'));
      }
    }
  }
}
