import { gitErrorText } from '../../../lib/main/errorText';
import { isFullHash, shortHash } from '../../../lib/shared/hashes';
import {
  hashed,
  named,
  type Sentence,
  type Value,
} from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import {
  workingTreeHash,
  type CarryCheckoutTarget,
  type DirtyCheckoutAction,
  type TabMessage,
} from '../shared/protocol';
import { hasRef } from '../shared/refNames';
import { createBranchProblem } from '../shared/refValidation';
import { checkout, planRemoteCheckout, sayLeftBehind } from './checkout';
import { headCommit } from './commitLookup';
import { hasUnmergedEntries, readInProgress } from './inProgressOps';
import { reportFailure, say } from './operations';
import { commitExists, createBranchAt, repositoryIgnoresCase } from './refOps';
import { readHead, readRefs } from './refReads';
import { detachedHead } from './refs';
import type { RemoteAccess } from './remoteWork';
import { listStashes, type Stash } from './stashes';
import {
  applyOrPopStash,
  createBranchFromStash,
  dropStashEntry,
  pushStash,
  type CreateStashAsk,
} from './stashOps';
import {
  notInHistory,
  refsAlone,
  whileRunning,
  type Context,
} from './tabContext';

export type StashMessage = Extract<
  TabMessage,
  {
    readonly type:
      | 'createStash'
      | 'applyStash'
      | 'popStash'
      | 'dropStash'
      | 'stashBranch'
      | 'carryCheckout';
  }
>;

function targetLabelOf(target: CarryCheckoutTarget): string {
  return target.kind === 'commit' ? shortHash(target.hash) : target.name;
}

function targetValueOf(target: CarryCheckoutTarget): Value {
  return target.kind === 'commit'
    ? hashed(shortHash(target.hash))
    : named(target.name);
}

export class StashManagement {
  constructor(private readonly access: RemoteAccess) {}

  async receive(
    context: Context,
    message: StashMessage,
    picked: number | undefined,
  ): Promise<void> {
    switch (message.type) {
      case 'createStash':
        await this.createStash(context, message, message.request);
        return;
      case 'applyStash':
        await this.applyOrPop(
          context,
          message.name,
          message.commit,
          false,
          picked,
        );
        return;
      case 'popStash':
        await this.applyOrPop(
          context,
          message.name,
          message.commit,
          true,
          picked,
        );
        return;
      case 'dropStash':
        await this.dropStash(context, message.name, message.commit);
        return;
      case 'stashBranch':
        await this.stashBranch(
          context,
          message.name,
          message.stashName,
          message.stashCommit,
          picked,
          message.request,
        );
        return;
      case 'carryCheckout':
        await this.carryCheckout(
          context,
          message.target,
          message.action,
          picked,
        );
        return;
      default:
        return message satisfies never;
    }
  }

  private isShown(context: Context): boolean {
    return (
      (context.session !== undefined &&
        this.access.core.isActiveIn(context.session, context.root)) ||
      this.access.core.sessionShowing(context.root) !== undefined
    );
  }

  private finishModal(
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

  private async resolveStash(
    context: Context,
    commit: string,
  ): Promise<Stash | undefined> {
    if (!isFullHash(commit)) {
      return undefined;
    }
    const stashes = await listStashes(context.gitPath, context.root);
    return stashes.find((stash) => stash.commit === commit);
  }

  private createStash(
    context: Context,
    ask: CreateStashAsk,
    request: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        const [head, inProgress, conflicted] = await Promise.all([
          headCommit(context.gitPath, context.root),
          readInProgress(context.gitPath, context.root),
          hasUnmergedEntries(context.gitPath, context.root),
        ]);
        if (head === undefined) {
          this.finishModal(context, request, strings.stash.unbornHead);
          return;
        }
        if (inProgress !== undefined) {
          this.finishModal(
            context,
            request,
            strings.stash.operationPreventsStash(inProgress),
          );
          return;
        }
        if (conflicted) {
          this.finishModal(
            context,
            request,
            strings.stash.conflictsPreventStash,
          );
          return;
        }
        let outcome: 'saved' | 'nothing';
        try {
          outcome = await pushStash(context.gitPath, context.root, ask);
        } catch (error) {
          this.access.log.error(strings.log.createStashFailed);
          this.access.log.error(error);
          this.finishModal(
            context,
            request,
            strings.messages.couldNotStash(gitErrorText(error)),
          );
          return;
        }
        if (outcome === 'nothing') {
          this.finishModal(context, request, strings.stash.nothingToStash);
          return;
        }
        this.finishModal(context, request);
        this.access.log.info(strings.log.createdStash);
        await this.access.refreshes.refresh(context);
      }),
    );
  }

  private applyOrPop(
    context: Context,
    name: string,
    commit: string,
    drop: boolean,
    picked: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        const notify = this.access.core.notify(context);
        const [inProgress, conflicted] = await Promise.all([
          readInProgress(context.gitPath, context.root),
          hasUnmergedEntries(context.gitPath, context.root),
        ]);
        if (inProgress !== undefined) {
          say(
            this.access.log,
            notify,
            strings.messages.operationInProgress(inProgress),
          );
          return;
        }
        if (conflicted) {
          say(
            this.access.log,
            notify,
            strings.messages.resolveConflictsBeforeStash,
          );
          return;
        }
        const found = await this.resolveStash(context, commit);
        if (found === undefined) {
          notify('error', strings.messages.stashMissing(name));
          await this.access.refreshes.refresh(context, undefined, refsAlone);
          return;
        }
        let outcome: 'applied' | 'conflicts';
        try {
          outcome = await applyOrPopStash(
            context.gitPath,
            context.root,
            found.name,
            drop,
          );
        } catch (error) {
          reportFailure(
            this.access.log,
            notify,
            drop
              ? strings.log.popStashFailed(found.name)
              : strings.log.applyStashFailed(found.name),
            (reason) =>
              drop
                ? strings.messages.couldNotPopStash(found.name, reason)
                : strings.messages.couldNotApplyStash(found.name, reason),
            error,
          );
          await this.access.refreshes.refresh(context);
          return;
        }
        if (outcome === 'conflicts') {
          say(
            this.access.log,
            notify,
            drop
              ? strings.messages.stashPopConflicts(found.name)
              : strings.messages.stashApplyConflicts(found.name),
          );
        } else {
          this.access.log.info(
            drop
              ? strings.log.poppedStash(found.name)
              : strings.log.appliedStash(found.name),
          );
        }
        await this.access.refreshes.refresh(context);
        await context.tab.loadingHistory;
        await this.access.commitNavigation.showCommit(
          context,
          workingTreeHash,
          picked,
        );
      }),
    );
  }

  private dropStash(
    context: Context,
    name: string,
    commit: string,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        const notify = this.access.core.notify(context);
        const found = await this.resolveStash(context, commit);
        if (found === undefined) {
          notify('error', strings.messages.stashMissing(name));
          await this.access.refreshes.refresh(context, undefined, refsAlone);
          return;
        }
        try {
          await dropStashEntry(context.gitPath, context.root, found.name);
        } catch (error) {
          reportFailure(
            this.access.log,
            notify,
            strings.log.dropStashFailed(found.name),
            (reason) => strings.messages.couldNotDropStash(found.name, reason),
            error,
          );
          return;
        }
        this.access.log.info(strings.log.droppedStash(found.name));
        await this.access.refreshes.refresh(context, undefined, refsAlone);
      }),
    );
  }

  private stashBranch(
    context: Context,
    name: string,
    stashName: string,
    stashCommit: string,
    picked: number | undefined,
    request: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        const [{ head: before, refs, inProgress }, ignoresCase] =
          await Promise.all([
            readRefs(context.gitPath, context.root),
            repositoryIgnoresCase(context.gitPath, context.root),
          ]);
        if (inProgress !== undefined) {
          this.finishModal(
            context,
            request,
            strings.messages.operationInProgress(inProgress),
          );
          return;
        }
        const existing = refs
          .filter((ref) => ref.kind === 'branch')
          .map((ref) => ref.name);
        const problem = createBranchProblem(name, existing, ignoresCase);
        if (problem !== undefined) {
          this.finishModal(context, request, problem);
          return;
        }
        const found = await this.resolveStash(context, stashCommit);
        if (found === undefined) {
          this.finishModal(
            context,
            request,
            strings.messages.stashMissing(stashName),
          );
          await this.access.refreshes.refresh(context, undefined, refsAlone);
          return;
        }
        try {
          await createBranchFromStash(
            context.gitPath,
            context.root,
            name,
            found.name,
          );
        } catch (error) {
          this.access.log.error(
            strings.log.stashBranchFailed(name, found.name),
          );
          this.access.log.error(error);
          this.finishModal(
            context,
            request,
            strings.messages.couldNotBranchFromStash(name, gitErrorText(error)),
          );
          await this.access.refreshes.refresh(context);
          return;
        }
        this.finishModal(context, request);
        this.access.log.info(
          strings.log.createdBranchFromStash(name, found.name),
        );
        const detached = detachedHead(before);
        if (detached !== undefined) {
          await sayLeftBehind(
            this.access.log,
            this.access.core.notify(context),
            context,
            detached,
          );
        }
        await this.access.refreshes.refresh(context);
        await context.tab.loadingHistory;
        await this.access.commitNavigation.showHead(context, picked);
      }),
    );
  }

  private async canCarryTo(
    context: Context,
    target: CarryCheckoutTarget,
  ): Promise<boolean> {
    const notify = this.access.core.notify(context);
    if (target.kind === 'newBranch') {
      if (
        !isFullHash(target.commit) ||
        !(await commitExists(context.gitPath, context.root, target.commit))
      ) {
        notInHistory(context, target.commit);
        return false;
      }
      const [{ refs }, ignoresCase] = await Promise.all([
        readRefs(context.gitPath, context.root),
        repositoryIgnoresCase(context.gitPath, context.root),
      ]);
      const existing = refs
        .filter((ref) => ref.kind === 'branch')
        .map((ref) => ref.name);
      const problem = createBranchProblem(target.name, existing, ignoresCase);
      if (problem !== undefined) {
        notify('error', problem);
        return false;
      }
      return true;
    }
    if (target.kind === 'commit') {
      if (
        isFullHash(target.hash) &&
        (await commitExists(context.gitPath, context.root, target.hash))
      ) {
        return true;
      }
      notInHistory(context, target.hash);
      return false;
    }
    const { refs } = await readRefs(context.gitPath, context.root);
    if (!hasRef(refs, target)) {
      notify('error', strings.messages.noRefToCheckOut(target.name));
      return false;
    }
    if (target.kind === 'remote') {
      const plan = await planRemoteCheckout(
        context.gitPath,
        context.root,
        refs,
        target.name,
      );
      if (plan.kind === 'blocked') {
        say(this.access.log, notify, plan.message);
        return false;
      }
    }
    return true;
  }

  private async rollbackCarryStash(
    context: Context,
    created: Stash,
  ): Promise<void> {
    const notify = this.access.core.notify(context);
    const resolved = await this.resolveStash(context, created.commit);
    if (resolved === undefined) {
      return;
    }
    try {
      const restored = await applyOrPopStash(
        context.gitPath,
        context.root,
        resolved.name,
        true,
        { index: true },
      );
      if (restored === 'conflicts') {
        notify('info', strings.messages.stashRollbackKept(resolved.name));
      }
      return;
    } catch {
      const retry = await this.resolveStash(context, created.commit);
      if (retry === undefined) {
        return;
      }
      try {
        const restored = await applyOrPopStash(
          context.gitPath,
          context.root,
          retry.name,
          true,
        );
        if (restored === 'conflicts') {
          notify('info', strings.messages.stashRollbackKept(retry.name));
        }
      } catch (error) {
        this.access.log.error(strings.log.rollbackStashFailed(retry.name));
        this.access.log.error(error);
        notify('info', strings.messages.stashRollbackKept(retry.name));
      }
    }
  }

  private carryCheckout(
    context: Context,
    target: CarryCheckoutTarget,
    action: DirtyCheckoutAction,
    picked: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, () =>
      whileRunning(context, 'operating', async () => {
        const notify = this.access.core.notify(context);
        const [head, inProgress, conflicted] = await Promise.all([
          headCommit(context.gitPath, context.root),
          readInProgress(context.gitPath, context.root),
          hasUnmergedEntries(context.gitPath, context.root),
        ]);
        if (head === undefined) {
          notify('error', strings.stash.unbornHead);
          return;
        }
        if (inProgress !== undefined) {
          say(
            this.access.log,
            notify,
            strings.messages.operationInProgress(inProgress),
          );
          return;
        }
        if (conflicted) {
          notify('error', strings.stash.conflictsPreventStash);
          return;
        }
        if (!(await this.canCarryTo(context, target))) {
          return;
        }
        const label = targetLabelOf(target);
        const shownTarget = targetValueOf(target);
        const beforeTop = (await listStashes(context.gitPath, context.root))[0]
          ?.commit;
        let createdStash: Stash | undefined;
        try {
          const stashed = await pushStash(context.gitPath, context.root, {
            mode: 'all',
            message: strings.stash.autoMessage(label),
            includeUntracked: true,
            keepIndex: false,
          });
          if (stashed === 'saved') {
            const top = (await listStashes(context.gitPath, context.root))[0];
            if (top !== undefined && top.commit !== beforeTop) {
              createdStash = top;
            }
          }
        } catch (error) {
          reportFailure(
            this.access.log,
            notify,
            strings.log.createStashFailed,
            strings.messages.couldNotStash,
            error,
          );
          return;
        }
        let switched = false;
        if (target.kind === 'newBranch') {
          const beforeHead = await readHead(context.gitPath, context.root);
          try {
            await createBranchAt(
              context.gitPath,
              context.root,
              target.name,
              target.commit,
              true,
            );
            switched = true;
            this.access.log.info(
              strings.log.createdAndCheckedOutBranch(
                target.name,
                shortHash(target.commit),
              ),
            );
            const detached = detachedHead(beforeHead);
            if (detached !== undefined) {
              await sayLeftBehind(this.access.log, notify, context, detached);
            }
          } catch (error) {
            reportFailure(
              this.access.log,
              notify,
              strings.log.createBranchFailed(target.name),
              (reason) =>
                strings.messages.couldNotCreateBranch(target.name, reason),
              error,
            );
          }
        } else {
          switched =
            (await checkout(this.access.log, notify, context, target)) ===
            'checkedOut';
        }
        if (!switched) {
          if (createdStash !== undefined) {
            await this.rollbackCarryStash(context, createdStash);
          }
          await this.access.refreshes.refresh(context);
          return;
        }
        if (action === 'stash-and-pop' && createdStash !== undefined) {
          const resolved = await this.resolveStash(
            context,
            createdStash.commit,
          );
          if (resolved !== undefined) {
            try {
              const popped = await applyOrPopStash(
                context.gitPath,
                context.root,
                resolved.name,
                true,
              );
              if (popped === 'conflicts') {
                say(
                  this.access.log,
                  notify,
                  strings.messages.stashCarryConflicts(
                    shownTarget,
                    resolved.name,
                  ),
                );
                await this.access.refreshes.refresh(context);
                await context.tab.loadingHistory;
                await this.access.commitNavigation.showCommit(
                  context,
                  workingTreeHash,
                  picked,
                );
                return;
              }
            } catch (error) {
              say(
                this.access.log,
                notify,
                strings.messages.stashCarryKept(
                  shownTarget,
                  resolved.name,
                  gitErrorText(error),
                ),
              );
            }
          }
        } else if (action === 'stash' && createdStash !== undefined) {
          say(
            this.access.log,
            notify,
            strings.messages.stashedAndSwitched(shownTarget, createdStash.name),
          );
        }
        await this.access.refreshes.refresh(context);
        await context.tab.loadingHistory;
        await this.access.commitNavigation.showHead(context, picked);
      }),
    );
  }
}
