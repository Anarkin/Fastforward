import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import type { BinSummary, BinVolume } from '../shared/bin';
import { runDeletion } from './deletion';
import { linkFolderTest, type LinkFolder } from './linkFolders';

export async function itemBytes(
  item: string,
  linkFolder: LinkFolder = linkFolderTest(),
  listedAsLink?: boolean,
): Promise<number> {
  const stats = await fs.promises.lstat(item).catch(() => undefined);
  if (stats === undefined || stats.isSymbolicLink()) {
    return 0;
  }
  if (stats.isFile()) {
    return stats.size;
  }
  if (!stats.isDirectory() || (await linkFolder(item, listedAsLink))) {
    return 0;
  }
  const entries = await fs.promises
    .readdir(item, { withFileTypes: true })
    .catch(() => []);
  let total = 0;
  for (const entry of entries) {
    total += await itemBytes(
      path.join(item, entry.name),
      linkFolder,
      entry.isSymbolicLink(),
    );
  }
  return total;
}

export async function deletePaths(
  items: readonly string[],
  root?: string,
): Promise<string | undefined> {
  if (items.length === 0) {
    return undefined;
  }
  let firstFailure: string | undefined;
  await runDeletion(
    items,
    {
      progress: () => {},
      failed: (_name, reason) => {
        firstFailure ??= reason;
      },
    },
    { stopped: () => false, ...(root !== undefined && { root }) },
  );
  return firstFailure;
}

export async function pathExists(item: string): Promise<boolean> {
  return (await fs.promises.lstat(item).catch(() => undefined)) !== undefined;
}

export function summarizeVolumes(volumes: readonly BinVolume[]): BinSummary {
  const byLocation = new Map<string, BinVolume>();
  for (const volume of volumes) {
    if (volume.items <= 0) {
      continue;
    }
    const existing = byLocation.get(volume.location);
    if (existing === undefined) {
      byLocation.set(volume.location, volume);
    } else {
      byLocation.set(volume.location, {
        location: volume.location,
        items: existing.items + volume.items,
        bytes:
          existing.bytes !== undefined && volume.bytes !== undefined
            ? existing.bytes + volume.bytes
            : undefined,
      });
    }
  }
  const merged = [...byLocation.values()];
  const items = merged.reduce((sum, volume) => sum + volume.items, 0);
  const bytes = merged.every((volume) => volume.bytes !== undefined)
    ? merged.reduce((sum, volume) => sum + (volume.bytes ?? 0), 0)
    : undefined;
  return { items, bytes, volumes: merged };
}
