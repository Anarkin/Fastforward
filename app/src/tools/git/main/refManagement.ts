import { gitErrorText } from '../../../lib/main/errorText';
import { sameRoot } from '../../../lib/main/paths';
import { isFullHash, shortHash } from '../../../lib/shared/hashes';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { Bookmark, TabMessage } from '../shared/protocol';
import { hasRef, remoteDeleteKey, sameRef } from '../shared/refNames';
import {
  createBranchProblem,
  createTagProblem,
  isValidRemoteTagName,
  refNameProblem,
  renameBranchProblem,
} from '../shared/refValidation';
import { sayLeftBehind } from './checkout';
import { reportFailure, say } from './operations';
import {
  commitExists,
  createBranchAt,
  createLocalTag,
  deleteLocalBranch,
  deleteLocalTag,
  renameLocalBranch,
  repositoryIgnoresCase,
} from './refOps';
import { readRefs } from './refReads';
import { detachedHead } from './refs';
import type { RemoteTags } from './remoteTags';
import type { RemoteAccess } from './remoteWork';
import { listWorktrees } from './repositoryLocation';
import { isStashableDirtyCheckout } from './stashOps';
import { refsAlone, type Context } from './tabContext';
import { deleteRemoteRef } from './transfers';

export type RefMessage = Extract<
  TabMessage,
  {
    readonly type:
      | 'createBranch'
      | 'renameBranch'
      | 'deleteBranch'
      | 'deleteRemoteBranch'
      | 'createTag'
      | 'deleteTag'
      | 'deleteRemoteTag';
  }
>;

export class RefManagement {
  constructor(
    private readonly access: RemoteAccess,
    private readonly remoteTags: RemoteTags,
  ) {}

  async receive(
    context: Context,
    message: RefMessage,
    picked: number | undefined,
  ): Promise<void> {
    switch (message.type) {
      case 'createBranch':
        await this.createBranch(
          context,
          message.name,
          message.commit,
          message.checkout,
          picked,
          message.request,
        );
        return;
      case 'renameBranch':
        await this.renameBranch(context, message.name, message.to);
        return;
      case 'deleteBranch':
        await this.deleteBranch(context, message.name, message.force === true);
        return;
      case 'deleteRemoteBranch':
        await this.deleteRemoteBranch(context, message.remote, message.name);
        return;
      case 'createTag':
        await this.createTag(
          context,
          message.name,
          message.commit,
          message.message,
          message.request,
        );
        return;
      case 'deleteTag':
        await this.deleteTag(context, message.name);
        return;
      case 'deleteRemoteTag':
        await this.deleteRemoteTag(context, message.remote, message.name);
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

  private postBookmarks(
    context: Context,
    bookmarks: readonly Bookmark[],
  ): void {
    const message = { type: 'bookmarks', bookmarks } as const;
    const postedTo =
      context.session !== undefined &&
      this.access.core.isActiveIn(context.session, context.root)
        ? context.session
        : this.access.core.sessionShowing(context.root);
    context.post(message);
    const other = this.access.core.sessionShowingRepository(context.repository);
    if (other !== undefined && other !== postedTo) {
      this.access.core.live(other)?.post(message);
    }
  }

  private async replaceBookmark(
    context: Context,
    from: Bookmark,
    to: Bookmark,
  ): Promise<void> {
    const saved = this.access.storage.bookmarksOf(context.repository);
    if (saved === undefined || !hasRef(saved, from)) {
      return;
    }
    const updated = hasRef(saved, to)
      ? saved.filter((each) => !sameRef(each, from))
      : saved.map((each) => (sameRef(each, from) ? to : each));
    await this.access.storage.setBookmarks(context.repository, updated);
    this.postBookmarks(context, updated);
  }

  private async removeBookmark(
    context: Context,
    removed: Bookmark,
  ): Promise<void> {
    const saved = this.access.storage.bookmarksOf(context.repository);
    if (saved === undefined || !hasRef(saved, removed)) {
      return;
    }
    const updated = saved.filter((each) => !sameRef(each, removed));
    await this.access.storage.setBookmarks(context.repository, updated);
    this.postBookmarks(context, updated);
  }

  private createBranch(
    context: Context,
    name: string,
    commit: string,
    checkout: boolean,
    picked: number | undefined,
    request: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, async () => {
      if (
        !isFullHash(commit) ||
        !(await commitExists(context.gitPath, context.root, commit))
      ) {
        this.finishRefModal(
          context,
          request,
          strings.commits.notInHistory(commit),
        );
        return;
      }
      const [{ head: before, refs, inProgress }, ignoresCase] =
        await Promise.all([
          readRefs(context.gitPath, context.root),
          repositoryIgnoresCase(context.gitPath, context.root),
        ]);
      if (checkout && inProgress !== undefined) {
        this.finishRefModal(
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
        this.finishRefModal(context, request, problem);
        return;
      }
      try {
        await createBranchAt(
          context.gitPath,
          context.root,
          name,
          commit,
          checkout,
        );
      } catch (error) {
        if (
          checkout &&
          (await isStashableDirtyCheckout(
            context.gitPath,
            context.root,
            error,
          )) &&
          this.isShown(context)
        ) {
          this.finishRefModal(context, request);
          context.post({
            type: 'confirmDirtyCheckout',
            root: context.root,
            target: { kind: 'newBranch', name, commit },
          });
          return;
        }
        this.access.log.error(strings.log.createBranchFailed(name));
        this.access.log.error(error);
        this.finishRefModal(
          context,
          request,
          strings.messages.couldNotCreateBranch(name, gitErrorText(error)),
        );
        return;
      }
      this.finishRefModal(context, request);
      this.access.log.info(
        checkout
          ? strings.log.createdAndCheckedOutBranch(name, shortHash(commit))
          : strings.log.createdBranch(name, shortHash(commit)),
      );
      if (checkout) {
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
      } else {
        await this.access.refreshes.refresh(context, undefined, refsAlone);
      }
    });
  }

  private renameBranch(
    context: Context,
    name: string,
    to: string,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, async () => {
      if (name === to) {
        return;
      }
      const notify = this.access.core.notify(context);
      const [{ refs }, ignoresCase] = await Promise.all([
        readRefs(context.gitPath, context.root),
        repositoryIgnoresCase(context.gitPath, context.root),
      ]);
      const existing = refs
        .filter((ref) => ref.kind === 'branch')
        .map((ref) => ref.name);
      if (!existing.includes(name)) {
        notify('error', strings.messages.branchMissing(name));
        return;
      }
      const problem = renameBranchProblem(to, name, existing, ignoresCase);
      if (problem !== undefined) {
        notify('error', problem);
        return;
      }
      const caseOnly = ignoresCase && name.toLowerCase() === to.toLowerCase();
      try {
        await renameLocalBranch(
          context.gitPath,
          context.root,
          name,
          to,
          caseOnly,
        );
      } catch (error) {
        reportFailure(
          this.access.log,
          notify,
          strings.log.renameBranchFailed(name),
          (reason) => strings.messages.couldNotRenameBranch(name, reason),
          error,
        );
        return;
      }
      this.access.log.info(strings.log.renamedBranch(name, to));
      await this.replaceBookmark(
        context,
        { kind: 'branch', name },
        { kind: 'branch', name: to },
      );
      await this.access.refreshes.refresh(context, undefined, refsAlone);
    });
  }

  private deleteBranch(
    context: Context,
    name: string,
    force: boolean,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, async () => {
      const notify = this.access.core.notify(context);
      const { refs, head } = await readRefs(context.gitPath, context.root);
      if (!refs.some((ref) => ref.kind === 'branch' && ref.name === name)) {
        return;
      }
      if (head?.name === name) {
        notify('error', strings.messages.cannotDeleteCheckedOut(name));
        return;
      }
      const worktrees = await listWorktrees(context.gitPath, context.root);
      if (
        worktrees.some(
          (worktree) =>
            worktree.branch === name && !sameRoot(worktree.path, context.root),
        )
      ) {
        notify('error', strings.messages.cannotDeleteInWorktree(name));
        return;
      }
      let outcome: 'deleted' | 'unmerged';
      try {
        outcome = await deleteLocalBranch(
          context.gitPath,
          context.root,
          name,
          force,
        );
      } catch (error) {
        reportFailure(
          this.access.log,
          notify,
          strings.log.deleteBranchFailed(name),
          (reason) => strings.messages.couldNotDeleteBranch(name, reason),
          error,
        );
        return;
      }
      if (outcome === 'unmerged') {
        if (this.isShown(context)) {
          context.post({
            type: 'confirmForceDeleteBranch',
            root: context.root,
            name,
          });
        } else {
          notify('info', strings.messages.branchNotMerged(name));
        }
        return;
      }
      this.access.log.info(strings.log.deletedBranch(name));
      await this.removeBookmark(context, { kind: 'branch', name });
      await this.access.refreshes.refresh(context, undefined, refsAlone);
    });
  }

  private async deleteRemoteBranch(
    context: Context,
    remote: string,
    name: string,
  ): Promise<void> {
    if (refNameProblem(name, 'branch') !== undefined) {
      return;
    }
    const notify = this.access.core.notify(context);
    const full = `${remote}/${name}`;
    const deleted = await this.access.remoteWork.runningOn(
      context,
      'deletingRemote',
      remoteDeleteKey('remote', full),
      async () => {
        const { remotes } = await this.access.core.refsOf(context);
        if (!remotes.includes(remote)) {
          notify('info', strings.messages.noMatchingRemote(remote));
          return false;
        }
        return this.access.remoteWork.afterRemoteWork(
          context.repository,
          async () => {
            try {
              await deleteRemoteRef(
                context.gitPath,
                context.root,
                remote,
                `refs/heads/${name}`,
                { stop: this.access.quitting.signal },
              );
            } catch (error) {
              reportFailure(
                this.access.log,
                notify,
                strings.log.deleteRemoteBranchFailed(name, remote),
                (reason) =>
                  strings.messages.couldNotDeleteRemoteBranch(
                    name,
                    remote,
                    reason,
                  ),
                error,
              );
              return false;
            }
            say(
              this.access.log,
              notify,
              strings.messages.deletedRemoteBranch(name, remote),
            );
            return true;
          },
        );
      },
    );
    if (deleted) {
      await this.removeBookmark(context, { kind: 'remote', name: full });
      await this.access.refreshes.refresh(context, undefined, refsAlone);
    }
  }

  private createTag(
    context: Context,
    name: string,
    commit: string,
    message: string | undefined,
    request: number | undefined,
  ): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, async () => {
      if (
        !isFullHash(commit) ||
        !(await commitExists(context.gitPath, context.root, commit))
      ) {
        this.finishRefModal(
          context,
          request,
          strings.commits.notInHistory(commit),
        );
        return;
      }
      const [{ refs }, ignoresCase] = await Promise.all([
        readRefs(context.gitPath, context.root),
        repositoryIgnoresCase(context.gitPath, context.root),
      ]);
      const existing = refs
        .filter((ref) => ref.kind === 'tag')
        .map((ref) => ref.name);
      const problem = createTagProblem(name, existing, ignoresCase);
      if (problem !== undefined) {
        this.finishRefModal(context, request, problem);
        return;
      }
      try {
        await createLocalTag(
          context.gitPath,
          context.root,
          name,
          commit,
          message,
        );
      } catch (error) {
        this.access.log.error(strings.log.createTagFailed(name));
        this.access.log.error(error);
        this.finishRefModal(
          context,
          request,
          strings.messages.couldNotCreateTag(name, gitErrorText(error)),
        );
        return;
      }
      this.finishRefModal(context, request);
      this.access.log.info(strings.log.createdTag(name, shortHash(commit)));
      await this.access.refreshes.refresh(context, undefined, refsAlone);
    });
  }

  private deleteTag(context: Context, name: string): Promise<void> {
    return this.access.worktreeQueue.run(context.tab, async () => {
      const notify = this.access.core.notify(context);
      const { refs } = await readRefs(context.gitPath, context.root);
      if (!refs.some((ref) => ref.kind === 'tag' && ref.name === name)) {
        return;
      }
      try {
        await deleteLocalTag(context.gitPath, context.root, name);
      } catch (error) {
        reportFailure(
          this.access.log,
          notify,
          strings.log.deleteTagFailed(name),
          (reason) => strings.messages.couldNotDeleteTag(name, reason),
          error,
        );
        return;
      }
      this.access.log.info(strings.log.deletedTag(name));
      await this.removeBookmark(context, { kind: 'tag', name });
      await this.access.refreshes.refresh(context, undefined, refsAlone);
    });
  }

  private async deleteRemoteTag(
    context: Context,
    remote: string,
    name: string,
  ): Promise<void> {
    if (!isValidRemoteTagName(name)) {
      return;
    }
    const notify = this.access.core.notify(context);
    const full = `${remote}/${name}`;
    const deleted = await this.access.remoteWork.runningOn(
      context,
      'deletingRemote',
      remoteDeleteKey('remote-tag', full),
      async () => {
        const { remotes } = await this.access.core.refsOf(context);
        if (!remotes.includes(remote)) {
          notify('info', strings.messages.noMatchingRemote(remote));
          return false;
        }
        return this.access.remoteWork.afterRemoteWork(
          context.repository,
          async () => {
            try {
              await deleteRemoteRef(
                context.gitPath,
                context.root,
                remote,
                `refs/tags/${name}`,
                { stop: this.access.quitting.signal },
              );
            } catch (error) {
              reportFailure(
                this.access.log,
                notify,
                strings.log.deleteRemoteTagFailed(name, remote),
                (reason) =>
                  strings.messages.couldNotDeleteRemoteTag(
                    name,
                    remote,
                    reason,
                  ),
                error,
              );
              return false;
            }
            say(
              this.access.log,
              notify,
              strings.messages.deletedRemoteTag(name, remote),
            );
            return true;
          },
        );
      },
    );
    if (deleted) {
      await this.remoteTags.forgetRemoteTag(context.repository, remote, name);
      await this.removeBookmark(context, { kind: 'remote-tag', name: full });
      await this.access.refreshes.refresh(context, undefined, refsAlone);
      if (
        !sameRoot(
          this.access.storage.worktreeOf(context.repository),
          context.root,
        )
      ) {
        await this.remoteTags.refreshRefsShown(context.repository);
      }
    }
  }
}
