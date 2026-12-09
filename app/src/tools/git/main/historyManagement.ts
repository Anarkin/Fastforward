import { isFullHash, shortHash } from '../../../lib/shared/hashes';
import { hashed, named, type Value } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import {
  workingTreeHash,
  type HistoryTarget,
  type MergeMode,
  type RebaseMode,
  type ResetMode,
  type TabMessage,
} from '../shared/protocol';
import { hasRef } from '../shared/refNames';
import { sayLeftBehind } from './checkout';
import { headCommit } from './commitLookup';
import {
  cherryPickCommit,
  mergeTarget,
  rebaseOnto,
  resetToCommit,
  revertCommit,
} from './historyOps';
import { hasUnmergedEntries, readInProgress } from './inProgressOps';
import { reportFailure, say } from './operations';
import { commitExists } from './refOps';
import { readHead, readRefs } from './refReads';
import { detachedHead } from './refs';
import type { RemoteAccess } from './remoteWork';
import { notInHistory, whileRunning, type Context } from './tabContext';
import { uncommittedCount } from './workingTree';

export type HistoryMessage = Extract<
  TabMessage,
  { readonly type: 'merge' | 'rebase' | 'cherryPick' | 'revert' | 'reset' }
>;

interface ResolvedTarget {
  readonly refSpec: string;
  readonly label: string;
  readonly shown: Value;
}

export class HistoryManagement {
  constructor(private readonly access: RemoteAccess) {}

  async receive(
    context: Context,
    message: HistoryMessage,
    picked: number | undefined,
  ): Promise<void> {
    switch (message.type) {
      case 'merge':
        await this.merge(context, message.target, message.mode, picked);
        return;
      case 'rebase':
        await this.rebase(context, message.target, message.mode, picked);
        return;
      case 'cherryPick':
        await this.cherryPick(context, message.commit, picked);
        return;
      case 'revert':
        await this.revert(context, message.commit, picked);
        return;
      case 'reset':
        await this.reset(context, message.commit, message.mode, picked);
        return;
      default:
        return message satisfies never;
    }
  }

  private async guardReady(context: Context): Promise<boolean> {
    const notify = this.access.core.notify(context);
    const [head, inProgress, conflicted] = await Promise.all([
      headCommit(context.gitPath, context.root),
      readInProgress(context.gitPath, context.root),
      hasUnmergedEntries(context.gitPath, context.root),
    ]);
    if (head === undefined) {
      notify('error', strings.messages.noHeadCommit);
      return false;
    }
    if (inProgress !== undefined) {
      say(
        this.access.log,
        notify,
        strings.messages.operationInProgress(inProgress),
      );
      return false;
    }
    if (conflicted) {
      say(this.access.log, notify, strings.messages.resolveConflictsFirst);
      return false;
    }
    return true;
  }

  private async resolveTarget(
    context: Context,
    target: HistoryTarget,
  ): Promise<ResolvedTarget | undefined> {
    if (target.kind === 'commit') {
      if (
        !isFullHash(target.hash) ||
        !(await commitExists(context.gitPath, context.root, target.hash))
      ) {
        notInHistory(context, target.hash);
        return undefined;
      }
      const label = shortHash(target.hash);
      return { refSpec: target.hash, label, shown: hashed(label) };
    }
    const { refs } = await readRefs(context.gitPath, context.root);
    if (!hasRef(refs, target)) {
      this.access.core.notify(context)(
        'error',
        strings.messages.noRefForOperation(target.name),
      );
      return undefined;
    }
    const prefix =
      target.kind === 'branch'
        ? 'refs/heads/'
        : target.kind === 'remote'
          ? 'refs/remotes/'
          : 'refs/tags/';
    return {
      refSpec: `${prefix}${target.name}`,
      label: target.name,
      shown: named(target.name),
    };
  }

  private async resolveCommit(
    context: Context,
    commit: string,
  ): Promise<{ readonly label: string; readonly shown: Value } | undefined> {
    if (
      !isFullHash(commit) ||
      !(await commitExists(context.gitPath, context.root, commit))
    ) {
      notInHistory(context, commit);
      return undefined;
    }
    const label = shortHash(commit);
    return { label, shown: hashed(label) };
  }

  private async showAfter(
    context: Context,
    picked: number | undefined,
    workingTree: boolean,
  ): Promise<void> {
    await this.access.refreshes.refresh(context);
    await context.tab.loadingHistory;
    if (workingTree) {
      await this.access.commitNavigation.showCommit(
        context,
        workingTreeHash,
        picked,
      );
    } else {
      await this.access.commitNavigation.showHead(context, picked);
    }
  }

  private merge(
    context: Context,
    target: HistoryTarget,
    mode: MergeMode,
    picked: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        if (!(await this.guardReady(context))) {
          return;
        }
        const resolved = await this.resolveTarget(context, target);
        if (resolved === undefined) {
          return;
        }
        const notify = this.access.core.notify(context);
        let outcome: Awaited<ReturnType<typeof mergeTarget>>;
        try {
          outcome = await mergeTarget(
            context.gitPath,
            context.root,
            resolved.refSpec,
            mode,
          );
        } catch (error) {
          reportFailure(
            this.access.log,
            notify,
            strings.log.mergeFailed(resolved.label),
            (reason) => strings.messages.couldNotMerge(resolved.shown, reason),
            error,
          );
          await this.access.refreshes.refresh(context);
          return;
        }
        if (outcome === 'upToDate') {
          say(
            this.access.log,
            notify,
            strings.messages.alreadyUpToDate(resolved.shown),
          );
          return;
        }
        if (outcome === 'squashed') {
          this.access.log.info(strings.log.squashedTarget(resolved.label));
          notify('info', strings.messages.squashedChanges(resolved.shown));
          await this.showAfter(context, picked, true);
          return;
        }
        if (outcome === 'conflicts') {
          say(
            this.access.log,
            notify,
            mode === 'squash'
              ? strings.messages.squashConflicts(resolved.shown)
              : strings.messages.mergeConflicts(resolved.shown),
          );
          await this.showAfter(context, picked, true);
          return;
        }
        this.access.log.info(strings.log.mergedTarget(resolved.label));
        await this.showAfter(context, picked, false);
      }),
    );
  }

  private rebase(
    context: Context,
    target: HistoryTarget,
    mode: RebaseMode,
    picked: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        if (!(await this.guardReady(context))) {
          return;
        }
        const resolved = await this.resolveTarget(context, target);
        if (resolved === undefined) {
          return;
        }
        const notify = this.access.core.notify(context);
        let outcome: Awaited<ReturnType<typeof rebaseOnto>>;
        try {
          outcome = await rebaseOnto(
            context.gitPath,
            context.root,
            resolved.refSpec,
            mode,
          );
        } catch (error) {
          reportFailure(
            this.access.log,
            notify,
            strings.log.rebaseFailed(resolved.label),
            (reason) => strings.messages.couldNotRebase(resolved.shown, reason),
            error,
          );
          await this.access.refreshes.refresh(context);
          return;
        }
        if (outcome === 'upToDate') {
          say(
            this.access.log,
            notify,
            strings.messages.alreadyUpToDate(resolved.shown),
          );
          return;
        }
        if (outcome === 'conflicts') {
          say(
            this.access.log,
            notify,
            strings.messages.rebaseConflicts(resolved.shown),
          );
          await this.showAfter(context, picked, true);
          return;
        }
        if (outcome === 'autostashConflicts') {
          say(
            this.access.log,
            notify,
            strings.messages.rebaseOntoAutostashConflicts(resolved.shown),
          );
          await this.showAfter(context, picked, true);
          return;
        }
        this.access.log.info(strings.log.rebasedOnto(resolved.label));
        await this.showAfter(context, picked, false);
      }),
    );
  }

  private cherryPick(
    context: Context,
    commit: string,
    picked: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        if (!(await this.guardReady(context))) {
          return;
        }
        const resolved = await this.resolveCommit(context, commit);
        if (resolved === undefined) {
          return;
        }
        const notify = this.access.core.notify(context);
        let outcome: 'picked' | 'conflicts';
        try {
          outcome = await cherryPickCommit(
            context.gitPath,
            context.root,
            commit,
          );
        } catch (error) {
          reportFailure(
            this.access.log,
            notify,
            strings.log.cherryPickFailed(resolved.label),
            (reason) =>
              strings.messages.couldNotCherryPick(resolved.shown, reason),
            error,
          );
          await this.access.refreshes.refresh(context);
          return;
        }
        if (outcome === 'conflicts') {
          say(
            this.access.log,
            notify,
            strings.messages.cherryPickConflicts(resolved.shown),
          );
          await this.showAfter(context, picked, true);
          return;
        }
        this.access.log.info(strings.log.cherryPicked(resolved.label));
        await this.showAfter(context, picked, false);
      }),
    );
  }

  private revert(
    context: Context,
    commit: string,
    picked: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        if (!(await this.guardReady(context))) {
          return;
        }
        const resolved = await this.resolveCommit(context, commit);
        if (resolved === undefined) {
          return;
        }
        const notify = this.access.core.notify(context);
        let outcome: 'reverted' | 'conflicts';
        try {
          outcome = await revertCommit(context.gitPath, context.root, commit);
        } catch (error) {
          reportFailure(
            this.access.log,
            notify,
            strings.log.revertFailed(resolved.label),
            (reason) => strings.messages.couldNotRevert(resolved.shown, reason),
            error,
          );
          await this.access.refreshes.refresh(context);
          return;
        }
        if (outcome === 'conflicts') {
          say(
            this.access.log,
            notify,
            strings.messages.revertConflicts(resolved.shown),
          );
          await this.showAfter(context, picked, true);
          return;
        }
        this.access.log.info(strings.log.revertedCommit(resolved.label));
        await this.showAfter(context, picked, false);
      }),
    );
  }

  private reset(
    context: Context,
    commit: string,
    mode: ResetMode,
    picked: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        if (!(await this.guardReady(context))) {
          return;
        }
        const resolved = await this.resolveCommit(context, commit);
        if (resolved === undefined) {
          return;
        }
        const notify = this.access.core.notify(context);
        const beforeHead = await readHead(context.gitPath, context.root);
        try {
          await resetToCommit(context.gitPath, context.root, commit, mode);
        } catch (error) {
          reportFailure(
            this.access.log,
            notify,
            strings.log.resetFailed(resolved.label),
            (reason) => strings.messages.couldNotReset(resolved.shown, reason),
            error,
          );
          await this.access.refreshes.refresh(context);
          return;
        }
        this.access.log.info(strings.log.resetToCommit(mode, resolved.label));
        const detached = detachedHead(beforeHead);
        if (detached !== undefined && detached !== commit) {
          await sayLeftBehind(this.access.log, notify, context, detached);
        }
        await this.access.refreshes.refresh(context);
        await context.tab.loadingHistory;
        const showWorking =
          mode !== 'hard' &&
          context.tab.scanned !== undefined &&
          uncommittedCount(context.tab.scanned) > 0;
        if (showWorking) {
          await this.access.commitNavigation.showCommit(
            context,
            workingTreeHash,
            picked,
          );
        } else {
          await this.access.commitNavigation.showHead(context, picked);
        }
      }),
    );
  }
}
