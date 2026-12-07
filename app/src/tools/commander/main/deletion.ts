import { codeOf } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import type { TransferProgress } from '../shared/transfers';
import { reasonOf } from '../../../lib/main/reasons';
import type { TransferEnd } from './transfer';
import { linkFolderTest, type LinkFolder } from './linkFolders';

export interface DeletionEvents {
  readonly progress: (progress: TransferProgress) => void;
  readonly failed: (name: string, reason: string) => void;
}

export interface DeletionOptions {
  readonly stopped: () => boolean;
  readonly now?: () => number;
  readonly progressEvery?: number;
  readonly linkFolder?: LinkFolder;
  readonly root?: string;
}

interface Item {
  readonly item: string;
  readonly folder: boolean;
  readonly bytes: number;
}

async function itemsUnder(
  item: string,
  found: Item[],
  linkFolder: LinkFolder,
  listedAsLink?: boolean,
): Promise<void> {
  const stats = await fs.promises.lstat(item).catch(() => undefined);
  if (stats === undefined) {
    return;
  }
  if (stats.isDirectory()) {
    if (!(await linkFolder(item, listedAsLink))) {
      const entries = await fs.promises
        .readdir(item, { withFileTypes: true })
        .catch(() => []);
      for (const entry of entries) {
        await itemsUnder(
          path.join(item, entry.name),
          found,
          linkFolder,
          entry.isSymbolicLink(),
        );
      }
    }
    found.push({ item, folder: true, bytes: 0 });
    return;
  }
  found.push({
    item,
    folder: false,
    bytes: stats.isFile() ? stats.size : 0,
  });
}

export async function unlinked(item: string): Promise<void> {
  try {
    await fs.promises.unlink(item);
  } catch (error) {
    const code = codeOf(error);
    if (process.platform === 'win32' && code === 'EPERM') {
      const stats = await fs.promises.lstat(item).catch(() => undefined);
      if (stats?.isSymbolicLink() === true) {
        await fs.promises.rmdir(item).catch(() => fs.promises.unlink(item));
        return;
      }
      await fs.promises.chmod(item, 0o666).catch(() => undefined);
      await fs.promises.unlink(item);
      return;
    }
    if (code === 'EISDIR') {
      await fs.promises.rmdir(item);
      return;
    }
    throw error;
  }
}

export async function runDeletion(
  sources: readonly string[],
  events: DeletionEvents,
  {
    stopped,
    now = Date.now,
    progressEvery = 100,
    linkFolder = linkFolderTest(),
    root,
  }: DeletionOptions,
): Promise<TransferEnd> {
  const items: Item[] = [];
  for (const source of sources) {
    if (stopped()) {
      return 'stopped';
    }
    await itemsUnder(source, items, linkFolder);
  }
  const files = items.filter((each) => !each.folder);
  const totalFiles = files.length;
  const totalBytes = files.reduce((sum, each) => sum + each.bytes, 0);
  let done = 0;
  let bytes = 0;
  let reported = Number.NEGATIVE_INFINITY;
  const report = (current: string | undefined, always = false) => {
    const at = now();
    if (always || at - reported >= progressEvery) {
      reported = at;
      events.progress({
        files: done,
        totalFiles,
        bytes,
        totalBytes,
        ...(current !== undefined && { current }),
      });
    }
  };
  report(undefined, true);
  const failedUnder = new Set<string>();
  const base = root ?? path.dirname(sources[0] ?? '');
  const failed = (item: string, error: unknown) => {
    const relative = path.relative(base, item);
    events.failed(
      relative === '' ? path.basename(item) : relative,
      reasonOf(error),
    );
    for (let up = path.dirname(item); up !== base; up = path.dirname(up)) {
      if (failedUnder.has(up) || up === path.dirname(up)) {
        break;
      }
      failedUnder.add(up);
    }
  };
  for (const { item, folder, bytes: size } of items) {
    if (stopped()) {
      report(undefined, true);
      return 'stopped';
    }
    if (folder) {
      if (failedUnder.has(item)) {
        continue;
      }
      try {
        await fs.promises.rmdir(item);
      } catch (error) {
        if (codeOf(error) !== 'ENOENT') {
          failed(item, error);
        }
      }
      continue;
    }
    report(item);
    try {
      await unlinked(item);
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') {
        failed(item, error);
      }
    }
    done += 1;
    bytes += size;
  }
  report(undefined, true);
  return 'done';
}
