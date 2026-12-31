import { listIndex, listTree, listUntracked, uniquePaths } from './fileLists';
import type { WorkingTree } from './workingTree';
import { noteIndexPaths, type Context, type TabWork } from './tabContext';
import { shownCommit } from '../../../lib/shared/comparisons';

export class TreePaths {
  private readonly treeRequests = new WeakMap<TabWork, number>();

  private async indexPathsOf(
    context: Pick<Context, 'gitPath' | 'root' | 'tab'>,
  ): Promise<readonly string[]> {
    const { tab } = context;
    if (tab.indexPaths !== undefined) {
      return tab.indexPaths;
    }
    const scan = ++tab.indexScan;
    const paths = await listIndex(context.gitPath, context.root);
    noteIndexPaths(tab, scan, paths);
    return paths;
  }

  async inWorkingTree(
    context: Pick<Context, 'gitPath' | 'root' | 'tab'>,
    file: string,
  ): Promise<boolean> {
    const { tab } = context;
    const indexPaths = await this.indexPathsOf(context);
    if (indexPaths.includes(file)) {
      return true;
    }
    const untracked =
      tab.untrackedPaths ??
      (await listUntracked(context.gitPath, context.root));
    return untracked.includes(file);
  }

  async sendTree(
    context: Context,
    hash: string,
    refreshed?: WorkingTree,
  ): Promise<void> {
    const { gitPath, root, tab } = context;
    const request = (this.treeRequests.get(tab) ?? 0) + 1;
    this.treeRequests.set(tab, request);
    const commit = shownCommit(hash);
    let paths: string[];
    if (refreshed === undefined || commit !== undefined) {
      paths = await listTree(gitPath, root, commit);
    } else {
      const indexPaths = await this.indexPathsOf(context);
      paths = uniquePaths(refreshed.untracked, indexPaths);
    }
    if (tab.hash !== hash || this.treeRequests.get(tab) !== request) {
      return;
    }
    const shown = tab.shown.tree;
    const unchanged =
      refreshed !== undefined &&
      shown?.hash === hash &&
      shown.paths.length === paths.length &&
      shown.paths.every((file, index) => file === paths[index]);
    if (!unchanged) {
      context.post({ type: 'tree', hash, paths });
    }
  }
}
