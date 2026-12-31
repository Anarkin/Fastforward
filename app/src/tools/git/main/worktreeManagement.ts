import * as path from 'node:path';
import { gitErrorText } from '../../../lib/main/errorText';
import {
  isAllowedPath,
  isDevicePath,
  isLocalShare,
  sameRoot,
  shareServerOf,
} from '../../../lib/main/paths';
import { isFullHash } from '../../../lib/shared/hashes';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { nameProblem } from '../shared/clone';
import type { GitToHost, TabMessage } from '../shared/protocol';
import { hasRef } from '../shared/refNames';
import { createBranchProblem } from '../shared/refValidation';
import { cloneTargetProblem } from './clone';
import { isFolder, realPathReached } from './folders';
import { commitExists, repositoryIgnoresCase } from './refOps';
import { readRefs } from './refReads';
import type { RemoteAccess } from './remoteWork';
import { listWorktrees, type Worktree } from './repositoryLocation';
import type { RepositoryOpening } from './repositoryOpening';
import { runningGits } from './run';
import {
  abortLoading,
  whileRunning,
  type Context,
  type GitHost,
  type Session,
  type TabWork,
} from './tabContext';
import type { Watching } from './watching';
import {
  addWorktree,
  removeWorktree,
  type WorktreeAddPlan,
} from './worktreeOps';
import type { Worktrees } from './worktrees';

export type WorktreeTabMessage = Extract<
  TabMessage,
  {
    readonly type:
      'chooseWorktreeFolder' | 'checkWorktreeTarget' | 'addWorktree';
  }
>;

export type RemoveWorktreeMessage = Extract<
  GitToHost,
  { readonly type: 'removeWorktree' }
>;

export interface WorktreeManagementHost {
  readonly host: GitHost;
  readonly watching: Watching;
  readonly worktrees: Worktrees;
  readonly repositoryOpening: RepositoryOpening;
  readonly tabStates: ReadonlyMap<string, TabWork>;
  readonly tabState: (root: string) => TabWork;
  readonly knownRoot: (root: string) => string;
  readonly sendTabs: (session: Session) => void;
}

function sameBranch(a: string, b: string, ignoreCase: boolean): boolean {
  return ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b;
}

export class WorktreeManagement {
  private readonly trustedShares = new Set<string>();
  private readonly repoQueues = new Map<string, Promise<void>>();

  constructor(
    private readonly access: RemoteAccess,
    private readonly deps: WorktreeManagementHost,
  ) {}

  async receive(context: Context, message: WorktreeTabMessage): Promise<void> {
    switch (message.type) {
      case 'chooseWorktreeFolder':
        await this.chooseFolder(context, message.folder);
        return;
      case 'checkWorktreeTarget':
        await this.checkTarget(context, message.folder, message.name);
        return;
      case 'addWorktree':
        await this.add(context, message);
        return;
      default:
        return message satisfies never;
    }
  }

  private runForRepository<T>(
    repository: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const key =
      [...this.repoQueues.keys()].find((existing) =>
        sameRoot(existing, repository),
      ) ?? repository;
    const current = this.repoQueues.get(key) ?? Promise.resolve();
    const next = current.then(work);
    const tail = next.then(
      () => undefined,
      () => undefined,
    );
    this.repoQueues.set(key, tail);
    void tail.finally(() => {
      if (this.repoQueues.get(key) === tail) {
        this.repoQueues.delete(key);
      }
    });
    return next;
  }

  private trustFolder(folder: string | undefined): void {
    if (folder !== undefined) {
      const server = shareServerOf(folder);
      if (server !== undefined) {
        this.trustedShares.add(server);
      }
    }
  }

  private allowsShare(repository: string, server: string): boolean {
    if (isLocalShare(server) || this.trustedShares.has(server)) {
      return true;
    }
    return shareServerOf(repository) === server;
  }

  private isShown(context: Context): boolean {
    return (
      (context.session !== undefined &&
        this.access.core.isActiveIn(context.session, context.root)) ||
      this.access.core.sessionShowing(context.root) !== undefined
    );
  }

  private finishRefModal(
    context: Context,
    request: number | undefined,
    error?: Sentence,
  ): void {
    const req = request !== undefined ? { request } : {};
    if (error === undefined) {
      context.post({
        type: 'refResult',
        root: context.root,
        ...req,
        ok: true,
      });
      return;
    }
    if (this.isShown(context)) {
      context.post({
        type: 'refResult',
        root: context.root,
        ...req,
        ok: false,
        error,
      });
    } else {
      this.access.core.notify(context)('error', error);
    }
  }

  private async listRepoWorktrees(
    gitPath: string,
    preferredCwd: string,
    repository: string,
    extra: readonly string[] = [],
  ): Promise<Worktree[]> {
    const known = this.deps.worktrees.knownPaths(repository, extra);
    const cwd = (await isFolder(preferredCwd)) ? preferredCwd : repository;
    return listWorktrees(gitPath, cwd, known);
  }

  private async findWorktreeIndex(
    repository: string,
    listed: readonly Worktree[],
    target: string,
  ): Promise<number> {
    const direct = listed.findIndex((wt) => sameRoot(wt.path, target));
    if (direct !== -1) {
      return direct;
    }
    const allowed = (server: string) =>
      this.allowsShare(repository, server) ||
      listed.some((wt) => shareServerOf(wt.path) === server);
    if (!isAllowedPath(target, allowed) || isDevicePath(target)) {
      return -1;
    }
    const [targetReal, ...listedReals] = await Promise.all([
      realPathReached(target),
      ...listed.map((wt) => realPathReached(wt.path)),
    ]);
    return listedReals.findIndex((real) => sameRoot(real, targetReal));
  }

  private async chooseFolder(
    context: Context,
    candidate: string | undefined,
  ): Promise<void> {
    const allowed = (server: string) =>
      this.allowsShare(context.repository, server);
    const fallback = path.dirname(context.repository);
    const from =
      candidate !== undefined && isAllowedPath(candidate, allowed)
        ? candidate
        : isAllowedPath(fallback, allowed)
          ? fallback
          : undefined;
    const chosen = await this.deps.host.chooseFolder('worktree', from);
    if (chosen !== undefined) {
      this.trustFolder(chosen);
      context.post({ type: 'worktreeFolder', folder: chosen });
    }
  }

  private async targetProblem(
    context: Context,
    folder: string,
    name: string,
  ): Promise<Sentence | undefined> {
    const named = nameProblem(name);
    if (named !== undefined) {
      return named;
    }
    const allowed = (server: string) =>
      this.allowsShare(context.repository, server);
    const disk = await cloneTargetProblem(folder, name, allowed);
    if (disk !== undefined) {
      return disk;
    }
    const target = path.join(folder, name);
    const listed = await this.listRepoWorktrees(
      context.gitPath,
      context.root,
      context.repository,
    ).catch(() => []);
    return (await this.findWorktreeIndex(
      context.repository,
      listed,
      target,
    )) !== -1
      ? strings.clone.taken(target)
      : undefined;
  }

  private async checkTarget(
    context: Context,
    folder: string,
    name: string,
  ): Promise<void> {
    if (!this.isShown(context)) {
      return;
    }
    const problem = await this.targetProblem(context, folder, name);
    context.post({
      type: 'worktreeTarget',
      folder,
      name,
      ...(problem !== undefined && { problem }),
    });
  }

  private async add(
    context: Context,
    message: Extract<WorktreeTabMessage, { readonly type: 'addWorktree' }>,
  ): Promise<void> {
    await this.runForRepository(context.repository, () =>
      this.access.worktreeQueue.run(context.tab, () =>
        whileRunning(context, 'operating', async () => {
          const target = path.join(message.folder, message.name);
          try {
            const problem = await this.targetProblem(
              context,
              message.folder,
              message.name,
            );
            if (problem !== undefined) {
              this.finishRefModal(context, message.request, problem);
              return;
            }
            const [listed, { refs, remotes }, ignoreCase] = await Promise.all([
              this.listRepoWorktrees(
                context.gitPath,
                context.root,
                context.repository,
              ),
              readRefs(context.gitPath, context.root),
              repositoryIgnoresCase(context.gitPath, context.root),
            ]);
            const plan = await this.buildAddPlan(
              context,
              message,
              target,
              listed,
              refs,
              remotes,
              ignoreCase,
            );
            if ('error' in plan) {
              this.finishRefModal(context, message.request, plan.error);
              return;
            }
            await addWorktree(context.gitPath, context.root, plan);
          } catch (error) {
            this.access.log.error(strings.log.addWorktreeFailed(target));
            this.access.log.error(error);
            this.finishRefModal(
              context,
              message.request,
              strings.messages.couldNotAddWorktree(target, gitErrorText(error)),
            );
            return;
          }
          this.access.log.info(strings.log.addedWorktree(target));
          const fresh = await this.listRepoWorktrees(
            context.gitPath,
            context.root,
            context.repository,
            [target],
          ).catch(() => undefined);
          const taken =
            fresh !== undefined
              ? this.deps.worktrees.takeWorktrees(context.repository, fresh)
              : [];
          const addedIndex = await this.findWorktreeIndex(
            context.repository,
            taken,
            target,
          );
          const addedPath = addedIndex !== -1 ? taken[addedIndex].path : target;
          this.finishRefModal(context, message.request);
          const showing = this.access.core.sessionShowingRepository(
            context.repository,
          );
          if (showing !== undefined) {
            this.deps.sendTabs(showing);
          }
          if (message.switchTo) {
            this.access.core.save(
              this.access.storage.setWorktree(context.repository, addedPath),
            );
            if (showing !== undefined) {
              await this.deps.repositoryOpening.openTab(
                showing,
                context.repository,
              );
            }
            return;
          }
          await this.access.refreshes.refresh(context);
        }),
      ),
    );
  }

  private async buildAddPlan(
    context: Context,
    message: Extract<WorktreeTabMessage, { readonly type: 'addWorktree' }>,
    target: string,
    listed: readonly { readonly branch: string | undefined }[],
    refs: Awaited<ReturnType<typeof readRefs>>['refs'],
    remotes: readonly string[],
    ignoreCase: boolean,
  ): Promise<WorktreeAddPlan | { readonly error: Sentence }> {
    if (message.mode === 'existing') {
      const branch = message.branch?.trim() ?? '';
      if (branch === '' || !hasRef(refs, { kind: 'branch', name: branch })) {
        return { error: strings.messages.branchMissing(branch) };
      }
      if (
        listed.some(
          (wt) =>
            wt.branch !== undefined &&
            sameBranch(wt.branch, branch, ignoreCase),
        )
      ) {
        return { error: strings.messages.worktreeBranchInUse(branch) };
      }
      return { kind: 'existing', target, branch };
    }
    if (message.mode === 'new') {
      const branch = message.branch?.trim() ?? '';
      const existingBranches = refs
        .filter((ref) => ref.kind === 'branch')
        .map((ref) => ref.name);
      const branchProblem = createBranchProblem(
        branch,
        existingBranches,
        ignoreCase,
      );
      if (branchProblem !== undefined) {
        return { error: branchProblem };
      }
      if (message.trackRemote !== undefined && message.trackRemote !== '') {
        const remoteRef = refs.find(
          (ref) => ref.kind === 'remote' && ref.name === message.trackRemote,
        );
        if (remoteRef === undefined) {
          return {
            error: strings.messages.noRefForOperation(message.trackRemote),
          };
        }
        const canTrack =
          remoteRef.remote !== undefined && remotes.includes(remoteRef.remote);
        return {
          kind: 'new',
          target,
          branch,
          startPoint: canTrack
            ? `refs/remotes/${remoteRef.name}`
            : remoteRef.commit,
          track: canTrack,
        };
      }
      const commit = message.commit ?? '';
      if (
        !isFullHash(commit) ||
        !(await commitExists(context.gitPath, context.root, commit))
      ) {
        return { error: strings.commits.notInHistory(commit) };
      }
      return {
        kind: 'new',
        target,
        branch,
        startPoint: commit,
        track: false,
      };
    }
    const commit = message.commit ?? '';
    if (
      !isFullHash(commit) ||
      !(await commitExists(context.gitPath, context.root, commit))
    ) {
      return { error: strings.commits.notInHistory(commit) };
    }
    return { kind: 'detach', target, commit };
  }

  async removeFromSession(
    session: Session,
    repository: string,
    message: RemoveWorktreeMessage,
  ): Promise<void> {
    const activeRoot = this.deps.knownRoot(message.root);
    const activeTab = this.deps.tabState(activeRoot);
    const gitPath = this.access.gitPath();
    const operatingContext: Context = {
      gitPath,
      root: activeRoot,
      repository,
      tab: activeTab,
      session,
      post: (posted) => {
        if (
          posted.type !== 'notice' &&
          this.deps.tabStates.get(activeRoot) !== activeTab
        ) {
          return;
        }
        const shownIn = this.access.core.isActiveIn(session, activeRoot)
          ? session
          : this.access.core.sessionShowing(activeRoot);
        const live =
          shownIn === undefined ? undefined : this.access.core.live(shownIn);
        if (live !== undefined) {
          live.post(posted);
        }
      },
    };
    const notify = this.access.core.notify(operatingContext);
    await this.runForRepository(repository, () =>
      whileRunning(operatingContext, 'operating', async () => {
        const listed = await this.listRepoWorktrees(
          gitPath,
          activeRoot,
          repository,
        );
        const matchIndex = await this.findWorktreeIndex(
          repository,
          listed,
          message.targetRoot,
        );
        if (matchIndex === -1) {
          notify('error', strings.messages.worktreeMissing);
          const showing = this.access.core.sessionShowingRepository(repository);
          if (showing !== undefined) {
            await this.deps.worktrees.loadWorktrees(showing, repository);
          }
          return;
        }
        const worktree = listed[matchIndex];
        const isBareRepo = listed[0].bare;
        if ((!isBareRepo && matchIndex === 0) || worktree.bare) {
          notify('error', strings.messages.cannotRemoveMainWorktree);
          return;
        }
        const otherUsable = listed.find(
          (wt, index) => !wt.bare && !wt.missing && index !== matchIndex,
        );
        if (isBareRepo && !worktree.missing && otherUsable === undefined) {
          notify('error', strings.messages.cannotRemoveLastWorktree);
          return;
        }
        const name = worktree.branch ?? path.basename(worktree.path);
        if (worktree.locked === true) {
          notify(
            'error',
            strings.messages.worktreeLocked(name, worktree.lockReason),
          );
          return;
        }
        const worktreeReal = await realPathReached(worktree.path);
        const matchesWorktree = async (candidate: string): Promise<boolean> =>
          sameRoot(candidate, worktree.path) ||
          sameRoot(await realPathReached(candidate), worktreeReal);
        const tabEntries = [...this.deps.tabStates];
        const tabMatches = await Promise.all(
          tabEntries.map(([key]) => matchesWorktree(key)),
        );
        const targetEntries = tabEntries.filter(
          (_, index) => tabMatches[index],
        );
        const activeIsTarget = await matchesWorktree(activeRoot);
        const rootsToStop: string[] = [];
        for (const root of [
          worktree.path,
          ...targetEntries.map(([key]) => key),
          ...(activeIsTarget ? [activeRoot] : []),
        ]) {
          if (!rootsToStop.some((existing) => sameRoot(existing, root))) {
            rootsToStop.push(root);
          }
        }
        const runRemoval = async () => {
          for (const [, tab] of targetEntries) {
            abortLoading(tab);
          }
          for (const root of rootsToStop) {
            await this.deps.watching.stopWatchingRoot(root);
            await runningGits.stopInAndWait(root);
          }
          const resumeWatch = async () => {
            for (const root of rootsToStop) {
              const watchingSession = this.access.core.sessionShowing(root);
              if (watchingSession === undefined || watchingSession.disposed) {
                continue;
              }
              const freshContext = await this.access.core.context(
                watchingSession,
                root,
              );
              if (freshContext !== undefined) {
                void this.access.core.run(
                  strings.log.watchingFailed(root),
                  watchingSession,
                  () => this.deps.watching.watch(freshContext, watchingSession),
                  root,
                );
                return;
              }
            }
          };
          const activeExists = !activeIsTarget && (await isFolder(activeRoot));
          const runCwd = activeExists
            ? activeRoot
            : (otherUsable?.path ?? repository);
          const gitDir =
            !activeExists && otherUsable === undefined && isBareRepo
              ? repository
              : undefined;
          let outcome: 'removed' | 'dirty';
          try {
            outcome = await removeWorktree(
              gitPath,
              runCwd,
              worktree.path,
              message.force === true,
              gitDir,
            );
          } catch (error) {
            await resumeWatch();
            this.access.log.error(
              strings.log.removeWorktreeFailed(worktree.path),
            );
            this.access.log.error(error);
            notify(
              'error',
              strings.messages.couldNotRemoveWorktree(
                name,
                gitErrorText(error),
              ),
            );
            const showing =
              this.access.core.sessionShowingRepository(repository);
            if (showing !== undefined) {
              await this.deps.worktrees.loadWorktrees(showing, repository);
            }
            return;
          }
          if (outcome === 'dirty') {
            await resumeWatch();
            const showing =
              this.access.core.sessionShowingRepository(repository);
            if (showing !== undefined) {
              showing.post({
                type: 'confirmForceRemoveWorktree',
                root: this.access.storage.worktreeOf(repository),
                targetRoot: worktree.path,
                name,
              });
            } else {
              notify('info', strings.messages.worktreeDirtyNotRemoved(name));
            }
            return;
          }
          this.access.log.info(strings.log.removedWorktree(worktree.path));
          for (const [key, tab] of targetEntries) {
            this.deps.worktrees.forgetTab(key, tab);
          }
          const repoKeys = [...this.access.repositories.keys()];
          const repoMatches = await Promise.all(
            repoKeys.map((key) => matchesWorktree(key)),
          );
          for (const [index, key] of repoKeys.entries()) {
            if (repoMatches[index]) {
              this.access.repositories.delete(key);
            }
          }
          const fresh = await this.listRepoWorktrees(
            gitPath,
            otherUsable?.path ?? repository,
            repository,
          ).catch(() => undefined);
          const remaining =
            fresh !== undefined
              ? this.deps.worktrees.takeWorktrees(repository, fresh)
              : [];
          const fallback =
            remaining.find((each) => !each.bare && !each.missing)?.path ??
            repository;
          const storedNow = this.access.storage.worktreeOf(repository);
          const showing = this.access.core.sessionShowingRepository(repository);
          if (await matchesWorktree(storedNow)) {
            this.access.core.save(
              this.access.storage.setWorktree(repository, fallback),
            );
            if (showing !== undefined) {
              await this.deps.repositoryOpening.openTab(showing, repository);
            }
            return;
          }
          if (showing !== undefined) {
            this.deps.sendTabs(showing);
            const activeContext = await this.access.core.context(
              showing,
              storedNow,
            );
            if (activeContext !== undefined) {
              await this.access.refreshes.refresh(activeContext);
            }
          }
        };
        const runSerialized = targetEntries.reduceRight<() => Promise<void>>(
          (next, [, tab]) =>
            () =>
              this.access.worktreeQueue.run(tab, next),
          runRemoval,
        );
        await runSerialized();
      }),
    );
  }
}
