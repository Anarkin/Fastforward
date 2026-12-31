import { gitErrorText } from '../../../lib/main/errorText';
import { isFolder } from './folders';
import { hasGitFolder } from './repository';
import * as path from 'node:path';
import { runningGits } from './run';
import {
  listWorktrees,
  worktreeWasChanging,
  type Worktree,
} from './repositoryLocation';
import type { Log } from '../../../lib/main/log';
import { shortHash } from '../../../lib/shared/hashes';
import type { WorktreeInfo } from '../shared/protocol';
import { strings } from '../../../lib/shared/strings';
import { sameRoot } from '../../../lib/main/paths';
import type { GitStorage } from './storage';
import type { TabWork, Session, GitCore } from './tabContext';
import type { CommitSearch } from './commitSearch';
import { tabName } from './tabNames';

export interface WorktreesHost {
  readonly repositoryOf: (root: string) => string;
  readonly isActive: (root: string) => boolean;
  readonly sendTabs: (session: Session) => void;
}

function worktreeInfos(worktrees: readonly Worktree[]): WorktreeInfo[] {
  const [first] = worktrees;
  const main = first !== undefined && !first.bare;
  return worktrees
    .filter((worktree) => !worktree.bare)
    .map((worktree, index) => ({
      root: worktree.path,
      name:
        worktree.branch ??
        (worktree.head === undefined
          ? tabName(worktree.path)
          : shortHash(worktree.head)),
      folder: path.basename(worktree.path),
      main: main && index === 0,
      missing: worktree.missing,
      ...(worktree.branch === undefined ? { detached: true as const } : {}),
      ...(worktree.locked === true
        ? {
            locked: true,
            ...(worktree.lockReason !== undefined
              ? { lockReason: worktree.lockReason }
              : {}),
          }
        : {}),
    }));
}

export class Worktrees {
  private readonly worktreeListings = new Map<string, number>();

  constructor(
    private readonly log: Log,
    private readonly gitPath: () => string,
    private readonly storage: GitStorage,
    private readonly core: GitCore,
    private readonly commitSearch: CommitSearch,
    private readonly tabStates: Map<string, TabWork>,
    private readonly repositories: Map<string, string>,
    private readonly worktreeLists: Map<string, readonly WorktreeInfo[]>,
    private readonly host: WorktreesHost,
  ) {}

  takeWorktrees(
    repository: string,
    worktrees: readonly Worktree[],
  ): Worktree[] {
    this.worktreeListings.set(
      repository,
      (this.worktreeListings.get(repository) ?? 0) + 1,
    );
    const [first, ...rest] = worktrees;
    const spelled = first ? [{ ...first, path: repository }, ...rest] : [];
    for (const worktree of spelled) {
      this.repositories.set(worktree.path, repository);
    }
    this.worktreeLists.set(repository, worktreeInfos(spelled));
    return spelled;
  }

  async loadWorktrees(session: Session, repository: string): Promise<void> {
    const listing = (this.worktreeListings.get(repository) ?? 0) + 1;
    this.worktreeListings.set(repository, listing);
    const worktrees = await this.listedWorktrees(repository);
    if (
      worktrees === undefined ||
      this.worktreeListings.get(repository) !== listing
    ) {
      return;
    }
    const shown = JSON.stringify(this.worktreeLists.get(repository));
    this.forgetRemovedWorktrees(
      repository,
      this.takeWorktrees(repository, worktrees),
    );
    const shownIn = this.core.sessionShowingRepository(repository);
    if (
      JSON.stringify(this.worktreeLists.get(repository)) !== shown &&
      shownIn !== undefined
    ) {
      const page = this.core.live(shownIn);
      if (page) {
        this.host.sendTabs(page);
      }
    }
  }

  private forgetRemovedWorktrees(
    repository: string,
    listed: readonly Worktree[],
  ): void {
    for (const [root, tab] of this.tabStates) {
      if (
        sameRoot(this.host.repositoryOf(root), repository) &&
        !listed.some((worktree) => sameRoot(worktree.path, root)) &&
        !this.host.isActive(root)
      ) {
        this.forgetTab(root, tab);
      }
    }
    for (const [root, owner] of this.repositories) {
      if (
        sameRoot(owner, repository) &&
        !sameRoot(root, repository) &&
        !listed.some((worktree) => sameRoot(worktree.path, root)) &&
        !this.host.isActive(root)
      ) {
        this.repositories.delete(root);
      }
    }
  }

  forgetTab(root: string, tab: TabWork): void {
    this.tabStates.delete(root);
    runningGits.stopIn(root);
    tab.closed.abort();
    tab.loadingFiles.abort();
    tab.loadingDiff.abort();
    tab.loadingSelection.abort();
    tab.prefetching?.controller.abort();
    tab.prefetching = undefined;
    this.commitSearch.forget(root);
  }

  forgetRepository(repository: string): void {
    for (const [key] of this.worktreeListings) {
      if (sameRoot(key, repository)) {
        this.worktreeListings.delete(key);
      }
    }
    for (const [key] of this.worktreeLists) {
      if (sameRoot(key, repository)) {
        this.worktreeLists.delete(key);
      }
    }
    for (const [root, owner] of this.repositories) {
      if (sameRoot(owner, repository) || sameRoot(root, repository)) {
        this.repositories.delete(root);
      }
    }
  }

  knownPaths(repository: string, extra: readonly string[] = []): string[] {
    return [
      repository,
      this.storage.worktreeOf(repository),
      ...(this.worktreeLists.get(repository) ?? []).map(
        (worktree) => worktree.root,
      ),
      ...extra,
    ];
  }

  private async listedWorktrees(
    repository: string,
  ): Promise<Worktree[] | undefined> {
    const known = this.knownPaths(repository);
    const listed = await this.worktreesOf(repository, known).then(
      (worktrees) => ({ worktrees }),
      (error: unknown) => ({ error }),
    );
    if ('worktrees' in listed) {
      return listed.worktrees;
    }
    if (await worktreeWasChanging(listed.error, repository)) {
      this.log.info(strings.log.worktreesChanging(repository));
      return this.listedAfter(repository, known);
    }
    return this.listingFailed(repository, listed.error);
  }

  private listedAfter(
    repository: string,
    known: readonly string[],
  ): Promise<Worktree[] | undefined> {
    return this.worktreesOf(repository, known).catch((error: unknown) =>
      this.listingFailed(repository, error),
    );
  }

  private async listingFailed(
    repository: string,
    error: unknown,
  ): Promise<undefined> {
    if (
      (await isFolder(repository)) &&
      ((await hasGitFolder(repository)) ||
        !/not a git repository/.test(gitErrorText(error)))
    ) {
      this.log.error(strings.log.listingWorktreesFailed(repository));
      this.log.error(error);
    } else {
      this.log.info(strings.log.listingWorktreesFailed(repository));
    }
    return undefined;
  }

  private worktreesOf(
    repository: string,
    known: readonly string[],
  ): Promise<Worktree[]> {
    return listWorktrees(this.gitPath(), repository, known);
  }
}
