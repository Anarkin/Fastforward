import { codeOf } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import type { BigIntStats } from '../../../lib/main/files';
import * as path from 'node:path';
import { unlinked } from './deletion';
import { linkFolderTest, type LinkFolder } from './linkFolders';

export interface Stock {
  readonly remove: () => Promise<readonly string[]>;
}

interface Original {
  readonly item: string;
  readonly folder: boolean;
  readonly stats: BigIntStats;
  readonly kept?: true;
}

const lstatOf = (item: string): Promise<BigIntStats | undefined> =>
  fs.promises.lstat(item, { bigint: true }).catch(() => undefined);

async function originalsOf(
  item: string,
  found: Original[],
  linkFolder: LinkFolder,
  listedAsLink?: boolean,
): Promise<void> {
  const stats = await lstatOf(item);
  if (stats === undefined) {
    return;
  }
  const folder = stats.isDirectory();
  if (folder) {
    if (await linkFolder(item, listedAsLink)) {
      found.push({ item, folder: true, stats, kept: true });
      return;
    }
    const entries = await fs.promises
      .readdir(item, { withFileTypes: true })
      .catch(() => []);
    for (const entry of entries) {
      await originalsOf(
        path.join(item, entry.name),
        found,
        linkFolder,
        entry.isSymbolicLink(),
      );
    }
  } else if (!stats.isFile() && !stats.isSymbolicLink()) {
    found.push({ item, folder: false, stats, kept: true });
    return;
  }
  found.push({ item, folder, stats });
}

const unchanged = (was: BigIntStats, now: BigIntStats): boolean =>
  was.ino === now.ino &&
  was.dev === now.dev &&
  was.size === now.size &&
  was.mtimeNs === now.mtimeNs;

async function removedOriginal({
  item,
  folder,
  stats,
  kept,
}: Original): Promise<boolean> {
  if (kept === true) {
    return false;
  }
  if (folder) {
    try {
      await fs.promises.rmdir(item);
      return true;
    } catch (error) {
      const code = codeOf(error);
      if (code === 'ENOENT') {
        return true;
      }
      if (code === 'ENOTEMPTY' || code === 'EEXIST') {
        return false;
      }
      throw error;
    }
  }
  const now = await lstatOf(item);
  if (now === undefined) {
    return true;
  }
  if (!unchanged(stats, now)) {
    return false;
  }
  await unlinked(item);
  return true;
}

export async function stockOf(
  item: string,
  linkFolder: LinkFolder = linkFolderTest(),
): Promise<Stock> {
  const originals: Original[] = [];
  await originalsOf(item, originals, linkFolder);
  return {
    remove: async () => {
      const kept: string[] = [];
      for (const original of originals) {
        if (!(await removedOriginal(original))) {
          kept.push(original.item);
        }
      }
      return kept;
    },
  };
}
