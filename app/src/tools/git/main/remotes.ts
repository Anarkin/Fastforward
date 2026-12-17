import { readUpstream } from './branches';
import { readHead, readRefs, type Head } from './refReads';
import { fetchRemote } from './transfers';
import { listWorktrees } from './repositoryLocation';
import { checkout } from './checkout';
import type { Fetches } from './fetches';
import { finishOperation } from './inProgressOps';
import { foundUpstream, reportFailure, say } from './operations';
import { canPull, pullFromUpstream, type PullResult } from './pull';
import { pushToUpstream, type Pushed, type PushOptions } from './push';
import { isFullHash } from '../../../lib/shared/hashes';
import { hasRef } from '../shared/refNames';
import {
  workingTreeHash,
  type CheckoutTarget,
  type InProgressKind,
  type OperationStep,
  type PullMode,
  type TabMessage,
} from '../shared/protocol';
import { strings } from '../../../lib/shared/strings';
import { sameRoot } from '../../../lib/main/paths';
import {
  type Context,
  type Fetched,
  notInHistory,
  refsAlone,
  whileRunning,
} from './tabContext';
import type { RemoteTags } from './remoteTags';
import type { RemoteAccess } from './remoteWork';
import { uncommittedCount } from './workingTree';

export type RemoteMessage = Extract<
  TabMessage,
  {
    readonly type:
      | 'checkout'
      | 'fetch'
      | 'pull'
      | 'push'
      | 'pushTag'
      | 'pullBranch'
      | 'pushBranch'
      | 'finishOperation';
  }
>;

export class Remotes {
  constructor(
    private readonly access: RemoteAccess,
    private readonly fetches: Fetches,
    private readonly remoteTags: RemoteTags,
  ) {}

  async receive(
    context: Context,
    message: RemoteMessage,
    picked: number | undefined,
  ): Promise<void> {
    switch (message.type) {
      case 'checkout':
        await this.checkout(context, message.target, picked);
        return;
      case 'fetch':
        await this.fetches.fetch(context);
        return;
      case 'pull':
        await this.pull(context, picked, message.mode);
        return;
      case 'push':
        await this.push(context, {
          mode: message.mode,
          expectedCommit: message.expectedCommit,
          remote: message.remote,
        });
        return;
      case 'pushTag':
        await this.remoteTags.pushTag(context, message.name);
        return;
      case 'pullBranch':
        await this.pullBranch(context, message.name, picked, message.mode);
        return;
      case 'pushBranch':
        await this.pushBranch(context, message.name, {
          mode: message.mode,
          expectedCommit: message.expectedCommit,
          remote: message.remote,
        });
        return;
      case 'finishOperation':
        await this.finish(context, message.kind, message.step, picked);
        return;
      default:
        return message satisfies never;
    }
  }

  checkout(
    context: Context,
    target: CheckoutTarget,
    picked: number | undefined,
  ): Promise<void> {
    return this.queueHeadMove(context, () =>
      this.checkoutNow(context, target, picked),
    );
  }

  private isShown(context: Context): boolean {
    return (
      (context.session !== undefined &&
        this.access.core.isActiveIn(context.session, context.root)) ||
      this.access.core.sessionShowing(context.root) !== undefined
    );
  }

  private async checkoutNow(
    context: Context,
    target: CheckoutTarget,
    picked: number | undefined,
  ): Promise<void> {
    if (!(await this.checkable(context, target))) {
      return;
    }
    const outcome = await checkout(
      this.access.log,
      this.access.core.notify(context),
      context,
      target,
      { offerDirty: () => this.isShown(context) },
    );
    if (outcome === 'dirty') {
      context.post({
        type: 'confirmDirtyCheckout',
        root: context.root,
        target,
      });
      return;
    }
    if (outcome !== 'checkedOut') {
      return;
    }
    await this.access.refreshes.refresh(context);
    await context.tab.loadingHistory;
    await this.access.commitNavigation.showHead(context, picked);
  }

  private async checkable(
    context: Context,
    target: CheckoutTarget,
  ): Promise<boolean> {
    if (target.kind === 'commit') {
      if (isFullHash(target.hash) && context.tab.fullHistory.has(target.hash)) {
        return true;
      }
      notInHistory(context, target.hash);
      return false;
    }
    const { refs } = await readRefs(context.gitPath, context.root);
    if (hasRef(refs, target)) {
      return true;
    }
    this.access.core.notify(context)(
      'error',
      strings.messages.noRefToCheckOut(target.name),
    );
    return false;
  }

  pull(
    context: Context,
    picked: number | undefined,
    mode: PullMode = 'fast-forward',
    expectedBranch?: string,
  ): Promise<void> {
    return this.queueHeadMove(context, () =>
      this.pullNow(context, picked, mode, expectedBranch),
    );
  }

  private async pullNow(
    context: Context,
    picked: number | undefined,
    mode: PullMode,
    expectedBranch?: string,
  ): Promise<void> {
    const notify = this.access.core.notify(context);
    if (expectedBranch !== undefined) {
      const { refs, head } = await readRefs(context.gitPath, context.root);
      if (
        !refs.some(
          (ref) => ref.kind === 'branch' && ref.name === expectedBranch,
        )
      ) {
        return;
      }
      if (head?.name !== expectedBranch) {
        await this.pullOtherBranchQueued(context, expectedBranch, picked, mode);
        return;
      }
    }
    let fetched: Fetched | undefined;
    const outcome = await whileRunning<PullResult>(
      context,
      'pulling',
      async () => {
        if (await canPull(this.access.log, notify, context, undefined, mode)) {
          fetched = await this.fetches.fetchShown(context);
          return (await this.fetchedForPull(context, fetched))
            ? pullFromUpstream(
                this.access.log,
                notify,
                context,
                undefined,
                mode,
              )
            : 'unchanged';
        }
        return 'unchanged';
      },
    );
    if (outcome === 'pulled') {
      await this.access.refreshes.refresh(context);
      await context.tab.loadingHistory;
      await this.access.commitNavigation.showHead(context, picked);
    } else if (outcome === 'conflicts') {
      await this.access.refreshes.refresh(context);
      await context.tab.loadingHistory;
      await this.access.commitNavigation.showCommit(
        context,
        workingTreeHash,
        picked,
      );
    } else if (fetched) {
      await this.fetches.refreshFetched(context, fetched);
    }
  }

  private async fetchedForPull(
    context: Context,
    fetched: Fetched,
    branch?: string,
  ): Promise<boolean> {
    if (!fetched.failed) {
      return true;
    }
    const upstream = await readUpstream(
      context.gitPath,
      context.root,
      branch,
    ).catch(() => undefined);
    if (upstream?.kind !== 'found') {
      return false;
    }
    return (
      upstream.remote === '.' ||
      this.access.remoteWork
        .afterRemoteWork(context.repository, () =>
          fetchRemote(context.gitPath, context.root, upstream.remote, {
            stop: this.access.quitting.signal,
          }),
        )
        .then(
          () => true,
          () => false,
        )
    );
  }

  async push(context: Context, options: PushOptions = {}): Promise<void> {
    await this.access.worktreeQueue.wait(context.tab);
    const head = await readHead(context.gitPath, context.root).catch(
      () => undefined,
    );
    const pushed = await whileRunning(context, 'pushing', () =>
      this.pushAfterRemoteWork(context, head, options),
    );
    if (pushed === 'pushed') {
      await this.access.refreshes.refresh(context, undefined, refsAlone);
    } else if (pushed === 'rejected') {
      await this.fetches.fetch(context);
    }
  }

  private async pushAfterRemoteWork(
    context: Context,
    head: Head | undefined,
    options: PushOptions,
  ): Promise<Pushed> {
    if (head !== undefined && head.name === undefined) {
      foundUpstream(this.access.core.notify(context), { kind: 'detached' });
      return 'unchanged';
    }
    return this.access.remoteWork.afterRemoteWork(context.repository, () =>
      pushToUpstream(
        this.access.log,
        this.access.core.notify(context),
        context,
        this.access.quitting.signal,
        { ...options, branchNamed: head?.name },
      ),
    );
  }

  async pullBranch(
    context: Context,
    name: string,
    picked: number | undefined,
    mode: PullMode = 'fast-forward',
  ): Promise<void> {
    await this.access.worktreeQueue.wait(context.tab);
    const notify = this.access.core.notify(context);
    let fetched: Fetched | undefined;
    let moved = false;
    await this.access.remoteWork.runningOn(
      context,
      'pullingBranch',
      name,
      async () => {
        const { refs, head } = await this.access.core.refsOf(context);
        if (!refs.some((ref) => ref.kind === 'branch' && ref.name === name)) {
          return;
        }
        if (head?.name === name) {
          await this.pull(context, picked, mode, name);
          return;
        }
        const worktrees = await listWorktrees(context.gitPath, context.root);
        if (
          worktrees.some(
            (worktree) =>
              worktree.branch === name &&
              !sameRoot(worktree.path, context.root),
          )
        ) {
          notify('info', strings.messages.checkedOutElsewhere(name));
          return;
        }
        if (await canPull(this.access.log, notify, context, name, mode)) {
          fetched = await this.fetches.fetchShown(context);
          moved =
            (await this.fetchedForPull(context, fetched, name)) &&
            (await this.queueHeadMove(context, () =>
              this.moveToUpstream(context, name, picked, mode),
            ));
        }
      },
    );
    if (!moved && fetched) {
      await this.fetches.refreshFetched(context, fetched);
    }
  }

  private async pullOtherBranchQueued(
    context: Context,
    name: string,
    picked: number | undefined,
    mode: PullMode,
  ): Promise<void> {
    const notify = this.access.core.notify(context);
    const worktrees = await listWorktrees(context.gitPath, context.root);
    if (
      worktrees.some(
        (worktree) =>
          worktree.branch === name && !sameRoot(worktree.path, context.root),
      )
    ) {
      notify('info', strings.messages.checkedOutElsewhere(name));
      return;
    }
    if (!(await canPull(this.access.log, notify, context, name, mode))) {
      return;
    }
    const fetched = await this.fetches.fetchShown(context);
    const moved =
      (await this.fetchedForPull(context, fetched, name)) &&
      (await this.moveToUpstream(context, name, picked, mode));
    if (!moved) {
      await this.fetches.refreshFetched(context, fetched);
    }
  }

  private async moveToUpstream(
    context: Context,
    name: string,
    picked: number | undefined,
    mode: PullMode,
  ): Promise<boolean> {
    const { head } = await readRefs(context.gitPath, context.root);
    const checkedOut = head?.name === name;
    const outcome = await pullFromUpstream(
      this.access.log,
      this.access.core.notify(context),
      context,
      checkedOut ? undefined : name,
      mode,
    );
    if (outcome === 'unchanged') {
      return false;
    }
    if (checkedOut) {
      await this.access.refreshes.refresh(context);
      await context.tab.loadingHistory;
      if (outcome === 'conflicts') {
        await this.access.commitNavigation.showCommit(
          context,
          workingTreeHash,
          picked,
        );
      } else {
        await this.access.commitNavigation.showHead(context, picked);
      }
    } else {
      await this.access.refreshes.refresh(context, undefined, refsAlone);
    }
    return true;
  }

  private queueHeadMove<T>(
    context: Context,
    work: () => Promise<T>,
  ): Promise<T> {
    return this.access.worktreeQueue.run(context.tab, work);
  }

  async pushBranch(
    context: Context,
    name: string,
    options: PushOptions = {},
  ): Promise<void> {
    await this.access.worktreeQueue.wait(context.tab);
    const { refs, head } = await this.access.core.refsOf(context);
    if (!refs.some((ref) => ref.kind === 'branch' && ref.name === name)) {
      return;
    }
    const run = () =>
      this.access.remoteWork.afterRemoteWork(context.repository, () =>
        pushToUpstream(
          this.access.log,
          this.access.core.notify(context),
          context,
          this.access.quitting.signal,
          { ...options, branchNamed: name },
        ),
      );
    const pushed =
      head?.name === name
        ? await whileRunning(context, 'pushing', run)
        : await this.access.remoteWork.runningOn(
            context,
            'pushingBranch',
            name,
            run,
          );
    if (pushed === 'pushed') {
      await this.access.refreshes.refresh(context, undefined, refsAlone);
    } else if (pushed === 'rejected') {
      await this.fetches.fetch(context);
    }
  }

  private finish(
    context: Context,
    kind: InProgressKind,
    step: OperationStep,
    picked: number | undefined,
  ): Promise<void> {
    return this.queueHeadMove(context, () =>
      whileRunning(context, 'operating', async () => {
        const notify = this.access.core.notify(context);
        let outcome: Awaited<ReturnType<typeof finishOperation>>;
        try {
          outcome = await finishOperation(
            context.gitPath,
            context.root,
            kind,
            step,
          );
        } catch (error) {
          reportFailure(
            this.access.log,
            notify,
            strings.log.operationFailed(kind, step),
            (reason) =>
              strings.messages.couldNotFinishOperation(kind, step, reason),
            error,
          );
          await this.access.refreshes.refresh(context);
          return;
        }
        if (outcome === 'hasConflicts' && kind !== 'merge') {
          say(
            this.access.log,
            notify,
            strings.messages.cannotContinueWithConflicts(kind),
          );
          return;
        }
        if (outcome === 'inactive') {
          await this.access.refreshes.refresh(context);
          return;
        }
        if (outcome === 'conflicts' && kind !== 'merge') {
          say(
            this.access.log,
            notify,
            strings.messages.operationNextConflicts(kind),
          );
        } else if (outcome === 'autostashConflicts') {
          say(
            this.access.log,
            notify,
            strings.messages.rebaseAutostashConflicts,
          );
        }
        await this.access.refreshes.refresh(context);
        if (context.tab.loadingHistory) {
          await context.tab.loadingHistory;
        }
        if (
          outcome === 'done' &&
          context.tab.scanned !== undefined &&
          uncommittedCount(context.tab.scanned) === 0
        ) {
          await this.access.commitNavigation.showHead(context, picked);
        } else {
          await this.access.commitNavigation.showCommit(
            context,
            workingTreeHash,
            picked,
          );
        }
      }),
    );
  }
}
