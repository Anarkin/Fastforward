import { fs } from '../lib/main/files';
import * as path from 'node:path';
import type { SavedTab } from '../shell/main/savedTabs';
import { removed } from '../tools/commander/main/workFolders';

export const viewedRootsOf = (tabs: readonly SavedTab[]): string[] =>
  tabs.flatMap((tab) => {
    if (tab.tool === 'diff') {
      return tab.compare === undefined
        ? []
        : [tab.compare.old, tab.compare.new];
    }
    return (tab.tool === 'viewer' || tab.tool === 'editor') &&
      tab.root !== undefined
      ? [tab.root]
      : [];
  });

export async function removeUnviewedCopies(
  copies: string,
  viewed: readonly string[],
): Promise<void> {
  const kept = new Set(
    viewed.flatMap((file) => {
      const inside = path.relative(copies, file);
      const [entry] = inside.split(path.sep);
      return inside === '' || entry === '..' || path.isAbsolute(inside)
        ? []
        : [entry];
    }),
  );
  const entries = await fs.promises.readdir(copies).catch(() => []);
  await Promise.all(
    entries
      .filter((entry) => !kept.has(entry))
      .map((entry) => removed(path.join(copies, entry)).catch(() => undefined)),
  );
}
