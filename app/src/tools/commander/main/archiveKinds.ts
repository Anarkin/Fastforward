import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { folderKey } from '../shared/paths';
import type { ArchiveBranch, ArchiveTree } from './archiveTree';

export interface Arriving {
  readonly name: string;
  readonly folder: boolean;
  readonly children: () => Promise<readonly Arriving[]>;
}

export interface OtherKind {
  readonly item: string;
  readonly folderThere: boolean;
}

export const arrivingBranch = ({
  parts,
  folder,
  children,
}: ArchiveBranch): Arriving => ({
  name: parts.at(-1) ?? '',
  folder,
  children: () => Promise.resolve(children.map(arrivingBranch)),
});

function arrivingEntry(file: string, folder: boolean): Arriving {
  return {
    name: path.basename(file),
    folder,
    children: async () => {
      const entries = await fs.promises
        .readdir(file, { withFileTypes: true })
        .catch(() => []);
      return entries
        .filter((entry) => !entry.isSymbolicLink())
        .map((entry) =>
          arrivingEntry(path.join(file, entry.name), entry.isDirectory()),
        );
    },
  };
}

export async function arrivingFromDisk(
  files: readonly string[],
): Promise<Arriving[]> {
  const found = await Promise.all(
    files.map((file) =>
      fs.promises.lstat(file).then(
        (stats) =>
          stats.isSymbolicLink()
            ? undefined
            : arrivingEntry(file, stats.isDirectory()),
        () => undefined,
      ),
    ),
  );
  return found.filter((each) => each !== undefined);
}

export async function otherKindIn(
  tree: Pick<ArchiveTree, 'entries'>,
  inner: readonly string[],
  arriving: readonly Arriving[],
  platform: NodeJS.Platform,
  within: readonly string[] = [],
): Promise<OtherKind | undefined> {
  const there = new Map(
    (tree.entries([...inner, ...within]) ?? []).map((entry) => [
      folderKey(entry.name, platform),
      entry,
    ]),
  );
  for (const each of arriving) {
    const entry = there.get(folderKey(each.name, platform));
    if (entry === undefined) {
      continue;
    }
    const at = [...within, entry.name];
    if (entry.folder !== each.folder) {
      return { item: at.join('/'), folderThere: entry.folder };
    }
    const deeper = entry.folder
      ? await otherKindIn(tree, inner, await each.children(), platform, at)
      : undefined;
    if (deeper !== undefined) {
      return deeper;
    }
  }
  return undefined;
}
