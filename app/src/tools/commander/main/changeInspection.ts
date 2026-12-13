import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import type { Store } from '../../../lib/main/stateStore';
import { strings } from '../../../lib/shared/strings';
import type { Page, ShellAccess } from '../../../shell/main/toolContract';
import {
  maxRecentRenameConfigs,
  renameConfigSchema,
  sameRenameConfig,
  type ChangeFileInfo,
  type ChangeProgress,
  type ChangeTab,
  type RenameConfig,
  type RenamePair,
} from '../shared/changeFiles';
import { isAnimatedImage, storedSizeOf } from '../shared/imageHeader';
import {
  imageConfigSchema,
  isResizableImageFile,
  maxRecentImageConfigs,
  sameImageConfig,
  type ImageConfig,
} from '../shared/imagePlan';
import {
  isMediaFile,
  mediaWriteKind,
  type MediaInfo,
} from '../shared/mediaTypes';
import { parentFolder } from '../shared/protocol';
import { nameProblem } from '../shared/names';
import { folderKey } from '../shared/paths';
import {
  isSafeRelative,
  joinRelative,
  relativeBaseOf,
  relativeDirOf,
  remapperOf,
  separatorOf,
} from '../shared/renamePaths';
import { sides as bothSides, type Side } from '../shared/sides';
import { readFileFlags } from './fileFlags';
import { listedIn } from './listedEntries';
import type { MediaMetadataAccess } from './mediaMetadata';
import type { Listing, Pane, Sides } from './sides';

export interface ChangeSession {
  readonly tab: string;
  readonly side: Side;
  readonly folder: string;
  readonly initialTab: ChangeTab;
  page: Page;
  items: ChangeFileInfo[];
  existingRelatives: string[];
  readonly undoStack: (readonly RenamePair[])[];
  mediaPending: boolean;
  mediaAbort: AbortController | undefined;
  workAbort: AbortController | undefined;
  workPromise: Promise<void> | undefined;
  progress: ChangeProgress | undefined;
}

export function createChangeSession(options: {
  readonly tab: string;
  readonly side: Side;
  readonly folder: string;
  readonly initialTab: ChangeTab;
  readonly page: Page;
  readonly items: ChangeFileInfo[];
  readonly existingRelatives: string[];
  readonly mediaPending: boolean;
}): ChangeSession {
  return {
    ...options,
    undoStack: [],
    mediaAbort: undefined,
    workAbort: undefined,
    workPromise: undefined,
    progress: undefined,
  };
}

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

const recentStoreKey = 'recentRenames';
const lastImageConfigStoreKey = 'lastImageConfig';
const recentImagesStoreKey = 'recentImages';

function decodeLastImageConfig(raw: unknown): ImageConfig | undefined {
  return imageConfigSchema.decode(raw);
}

function decodeRecentImages(raw: unknown): ImageConfig[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: ImageConfig[] = [];
  for (const item of raw) {
    const decoded = imageConfigSchema.decode(item);
    if (decoded !== undefined) {
      out.push(decoded);
    }
  }
  return out.slice(0, maxRecentImageConfigs);
}

function nextRecentImages(raw: unknown, config: ImageConfig): ImageConfig[] {
  const existing = decodeRecentImages(raw);
  return [
    config,
    ...existing.filter((entry) => !sameImageConfig(entry, config)),
  ].slice(0, maxRecentImageConfigs);
}

function decodeRecent(raw: unknown): RenameConfig[] {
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

function nextRecentRenames(raw: unknown, config: RenameConfig): RenameConfig[] {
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
  const remapped = remapperOf(completed, platform);
  return items.map((item) => {
    const next = remapped(item.relative);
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

const imageHeaderProbeBytes = 65_536;

async function readImageHeaderInfo(file: string): Promise<{
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly animated?: boolean | undefined;
}> {
  let handle: Awaited<ReturnType<typeof fs.promises.open>> | undefined;
  try {
    handle = await fs.promises.open(file, 'r');
    const buffer = Buffer.allocUnsafe(imageHeaderProbeBytes);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const slice = buffer.subarray(0, bytesRead);
    const size = storedSizeOf(slice);
    const animated = isAnimatedImage(slice);
    return {
      ...(size !== undefined && { width: size.width, height: size.height }),
      ...(animated && { animated: true }),
    };
  } catch {
    return {};
  } finally {
    await handle?.close().catch(() => undefined);
  }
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
  const isSymlink = stat?.isSymbolicLink() === true;
  const header =
    !isFolder && !isSymlink && isResizableImageFile(name)
      ? await readImageHeaderInfo(full)
      : undefined;
  const media: MediaInfo | undefined = isFolder
    ? undefined
    : {
        writeKind: mediaWriteKind(name),
        ...(header?.width !== undefined && { width: header.width }),
        ...(header?.height !== undefined && { height: header.height }),
        ...(header?.animated === true && { animated: true }),
      };
  return {
    relative,
    name,
    folder: isFolder,
    ...(isSymlink && { symlink: true }),
    ...(stat !== undefined && !isFolder && { size: stat.size }),
    ...(stat !== undefined && {
      modified: stat.mtimeMs,
      ...(stat.birthtimeMs > 0 && { created: stat.birthtimeMs }),
    }),
    ...(media !== undefined && { media }),
    ...(flags !== undefined && { flags }),
  };
}

export async function listExistingRelatives(
  folder: string,
  items: readonly ChangeFileInfo[],
  platform: NodeJS.Platform,
): Promise<string[]> {
  const dirs = new Map<string, string>();
  for (const item of items) {
    const dir = relativeDirOf(item.relative, platform);
    if (!dirs.has(dir)) {
      dirs.set(dir, separatorOf(item.relative, platform));
    }
  }
  const results = await Promise.all(
    [...dirs.entries()].map(async ([dir, sep]) => {
      const fullDir = dir === '' ? folder : path.join(folder, dir);
      const entries = await fs.promises.readdir(fullDir).catch(() => []);
      return entries.map((entry) => joinRelative(dir, entry, sep));
    }),
  );
  return results.flat();
}

export function mediaFilePaths(
  folder: string,
  items: readonly ChangeFileInfo[],
  skipRelatives?: ReadonlySet<string>,
): string[] {
  return items
    .filter(
      (item) =>
        !item.folder &&
        item.symlink !== true &&
        isMediaFile(item.name) &&
        skipRelatives?.has(item.relative) !== true,
    )
    .map((item) => path.join(folder, item.relative));
}

function mergeMediaInfo(
  existing: MediaInfo | undefined,
  read: MediaInfo,
): MediaInfo {
  const width = read.width ?? existing?.width;
  const height = read.height ?? existing?.height;
  const animated = existing?.animated === true || read.animated === true;
  return {
    ...read,
    ...(width !== undefined && { width }),
    ...(height !== undefined && { height }),
    ...(animated && { animated: true }),
  };
}

export function readChangeHistory(store: Store) {
  const recent = decodeRecent(store.get(recentStoreKey));
  const recentImages = decodeRecentImages(store.get(recentImagesStoreKey));
  const lastImageConfig = decodeLastImageConfig(
    store.get(lastImageConfigStoreKey),
  );
  return {
    recent,
    recentImages,
    ...(lastImageConfig !== undefined && { lastImageConfig }),
  };
}

export function saveRecentRename(
  store: Store,
  config: RenameConfig,
): Promise<void> {
  const next = nextRecentRenames(store.get(recentStoreKey), config);
  return store.update(recentStoreKey, next).catch(() => undefined);
}

export function saveImageConfigHistory(
  store: Store,
  config: ImageConfig,
): Promise<void> {
  const next = nextRecentImages(store.get(recentImagesStoreKey), config);
  return Promise.all([
    store.update(lastImageConfigStoreKey, config).catch(() => undefined),
    store.update(recentImagesStoreKey, next).catch(() => undefined),
  ]).then(() => undefined);
}

export function openChangeTargets(
  pane: Pane,
  names: readonly string[],
  platform: NodeJS.Platform,
):
  | { readonly ok: true; readonly names: string[] }
  | { readonly ok: false; readonly error?: string } {
  if (pane.archive !== undefined) {
    return { ok: false, error: strings.commander.changeFilesInArchive };
  }
  if (pane.elevated === true) {
    return { ok: false, error: strings.commander.changeFilesAsAdministrator };
  }
  const valid = [
    ...new Set(
      names.filter(
        (name) =>
          name !== parentFolder &&
          isSafeRelative(name, platform) &&
          listedIn(pane, name) !== undefined,
      ),
    ),
  ];
  return valid.length === 0 ? { ok: false } : { ok: true, names: valid };
}

export async function inspectOpenItems(
  folder: string,
  relatives: readonly string[],
  platform: NodeJS.Platform,
): Promise<{
  readonly items: ChangeFileInfo[];
  readonly existingRelatives: string[];
}> {
  const items = await Promise.all(
    relatives.map((relative) => inspectChangeFile(folder, relative, platform)),
  );
  const existingRelatives = await listExistingRelatives(
    folder,
    items,
    platform,
  );
  return { items, existingRelatives };
}

export function applyMediaRead(
  folder: string,
  items: readonly ChangeFileInfo[],
  read: ReadonlyMap<string, NonNullable<ChangeFileInfo['media']>>,
): {
  readonly items: ChangeFileInfo[];
  readonly byRelative: Record<string, NonNullable<ChangeFileInfo['media']>>;
} {
  const byRelative: Record<string, NonNullable<ChangeFileInfo['media']>> = {};
  const nextItems = items.map((item) => {
    const info = read.get(path.join(folder, item.relative));
    if (info === undefined) {
      return item;
    }
    const merged = mergeMediaInfo(item.media, info);
    byRelative[item.relative] = merged;
    return { ...item, media: merged };
  });
  return { items: nextItems, byRelative };
}

function preservePriorMedia(
  prior: ChangeFileInfo,
  fresh: ChangeFileInfo,
  dropOrientation: boolean,
): ChangeFileInfo {
  if (fresh.folder || prior.media === undefined) {
    return fresh;
  }
  const { orientation, ...withoutOrientation } = prior.media;
  const keepPrior =
    dropOrientation &&
    fresh.media?.width !== undefined &&
    fresh.media?.height !== undefined
      ? withoutOrientation
      : {
          ...withoutOrientation,
          ...(orientation !== undefined && { orientation }),
        };
  return {
    ...fresh,
    media: mergeMediaInfo(fresh.media, {
      ...keepPrior,
      width: fresh.media?.width ?? prior.media.width,
      height: fresh.media?.height ?? prior.media.height,
    }),
  };
}

async function refreshInspectedItems(
  folder: string,
  items: readonly ChangeFileInfo[],
  touched: readonly string[],
  reloadMedia: boolean,
  platform: NodeJS.Platform,
  mediaMetadata: MediaMetadataAccess | undefined,
  signal?: AbortSignal,
): Promise<{
  readonly items: ChangeFileInfo[];
  readonly reloaded: ReadonlySet<string>;
}> {
  const touchedSet = new Set(touched);
  const priorByRelative = new Map(items.map((item) => [item.relative, item]));
  const refreshed = await Promise.all(
    items.map(async (item) => {
      if (!touchedSet.has(item.relative)) {
        return item;
      }
      return inspectChangeFile(folder, item.relative, platform);
    }),
  );
  const preserveTouched = () =>
    refreshed.map((item) => {
      if (!touchedSet.has(item.relative)) {
        return item;
      }
      const prior = priorByRelative.get(item.relative);
      return prior === undefined
        ? item
        : preservePriorMedia(prior, item, reloadMedia);
    });
  if (!reloadMedia || mediaMetadata === undefined) {
    return { items: preserveTouched(), reloaded: new Set() };
  }
  const mediaItems = refreshed.filter(
    (item) =>
      touchedSet.has(item.relative) && !item.folder && isMediaFile(item.name),
  );
  if (mediaItems.length === 0) {
    return { items: preserveTouched(), reloaded: new Set() };
  }
  const mediaPaths = mediaItems.map((item) => path.join(folder, item.relative));
  const read = await mediaMetadata
    .read(mediaPaths, signal)
    .catch(() => undefined);
  if (read === undefined) {
    return { items: preserveTouched(), reloaded: new Set() };
  }
  const reloaded = new Set<string>();
  const nextItems = refreshed.map((item) => {
    const info = read.get(path.join(folder, item.relative));
    if (info !== undefined) {
      reloaded.add(item.relative);
      return { ...item, media: mergeMediaInfo(item.media, info) };
    }
    if (!touchedSet.has(item.relative)) {
      return item;
    }
    const prior = priorByRelative.get(item.relative);
    return prior === undefined
      ? item
      : preservePriorMedia(prior, item, reloadMedia);
  });
  return { items: nextItems, reloaded };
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

export async function refreshChangeSession(options: {
  readonly sides: Sides;
  readonly host: ChangePaneRefresher;
  readonly platform: NodeJS.Platform;
  readonly folder: string;
  readonly items: readonly ChangeFileInfo[];
  readonly touched: readonly string[];
  readonly moved: readonly RenamePair[];
  readonly reloadMedia: boolean;
  readonly refreshExisting: boolean;
  readonly mediaMetadata: MediaMetadataAccess | undefined;
  readonly signal: AbortSignal;
  readonly stillActive: () => boolean;
}): Promise<{
  readonly items: ChangeFileInfo[];
  readonly existingRelatives?: string[];
  readonly reloaded: ReadonlySet<string>;
}> {
  const baseItems =
    options.moved.length > 0
      ? remapSessionItems(options.items, options.moved, options.platform)
      : [...options.items];
  const refreshed = await refreshInspectedItems(
    options.folder,
    baseItems,
    options.touched,
    options.reloadMedia,
    options.platform,
    options.mediaMetadata,
    options.signal,
  );
  const existingRelatives = options.refreshExisting
    ? await listExistingRelatives(
        options.folder,
        refreshed.items,
        options.platform,
      )
    : undefined;
  if (options.stillActive()) {
    if (options.moved.length > 0) {
      refreshRenamedPanes(
        options.sides,
        options.host,
        options.platform,
        options.folder,
        options.moved,
      );
      const movedTargets = new Set(options.moved.map((pair) => pair.to));
      const extraTouched = options.touched.filter(
        (relative) => !movedTargets.has(relative),
      );
      if (extraTouched.length > 0) {
        refreshTouchedPanes(
          options.sides,
          options.host,
          options.platform,
          options.folder,
          extraTouched,
          false,
        );
      }
    } else if (options.touched.length > 0) {
      refreshTouchedPanes(
        options.sides,
        options.host,
        options.platform,
        options.folder,
        options.touched,
        true,
      );
    }
  }
  return {
    items: refreshed.items,
    ...(existingRelatives !== undefined && { existingRelatives }),
    reloaded: refreshed.reloaded,
  };
}

function refreshTouchedPanes(
  sides: Sides,
  host: ChangePaneRefresher,
  platform: NodeJS.Platform,
  folder: string,
  touched: readonly string[],
  relistStandard: boolean,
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
      } else if (relistStandard && pane.search === undefined) {
        void host
          .shell()
          .track(host.list(shownPage, showing.tab, side, pane.folder, 'show'));
      }
    }
  }
}
