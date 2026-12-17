import { gitErrorText } from '../../../lib/main/errorText';
import type { Log } from '../../../lib/main/log';
import { strings } from '../../../lib/shared/strings';
import { workingTreeHash, type TabMessage } from '../shared/protocol';
import { headCommit } from './commitLookup';
import type { CommitNavigation } from './commitNavigation';
import { createCommit, readCommitDetails } from './commitOps';
import { readInProgress } from './inProgressOps';
import type { Refreshes } from './refreshes';
import { whileRunning, type Context, type GitCore } from './tabContext';
import { uncommittedCount } from './workingTree';
import type { WorktreeQueue } from './worktreeQueue';

export type CommitMessage = Extract<
  TabMessage,
  { readonly type: 'loadCommitInfo' | 'commit' }
>;

export class Committing {
  constructor(
    private readonly log: Log,
    private readonly refreshes: Refreshes,
    private readonly commitNavigation: CommitNavigation,
    private readonly core: GitCore,
    private readonly queue: WorktreeQueue,
  ) {}

  async receive(
    context: Context,
    message: CommitMessage,
    picked: number | undefined,
  ): Promise<void> {
    switch (message.type) {
      case 'loadCommitInfo':
        await this.queue.wait(context.tab);
        await this.sendInfo(context);
        return;
      case 'commit':
        await this.queue.run(context.tab, () =>
          whileRunning(context, 'committing', () =>
            this.commit(context, message, picked),
          ),
        );
        return;
      default:
        return message satisfies never;
    }
  }

  private async sendInfo(context: Context): Promise<void> {
    try {
      const info = await readCommitDetails(context.gitPath, context.root);
      context.post({ type: 'commitInfo', info });
    } catch (error) {
      this.log.error(strings.log.commitInfoFailed);
      this.log.error(error);
      context.post({
        type: 'commitResult',
        root: context.root,
        ok: false,
        error: strings.messages.couldNotCommit(gitErrorText(error)),
      });
    }
  }

  private async commit(
    context: Context,
    message: Extract<CommitMessage, { readonly type: 'commit' }>,
    picked: number | undefined,
  ): Promise<void> {
    try {
      if ((await readInProgress(context.gitPath, context.root)) === 'rebase') {
        context.post({
          type: 'commitResult',
          root: context.root,
          ok: false,
          error: strings.commit.rebasingPreventCommit,
        });
        return;
      }
      if (
        message.amend &&
        message.amends !== undefined &&
        message.amends !== (await headCommit(context.gitPath, context.root))
      ) {
        context.post({
          type: 'commitResult',
          root: context.root,
          ok: false,
          error: strings.commit.amendedMovedOn,
        });
        await this.sendInfo(context);
        return;
      }
      await createCommit(context.gitPath, context.root, {
        message: message.message,
        amend: message.amend,
        noVerify: message.noVerify,
      });
    } catch (error) {
      this.log.error(strings.log.commitFailed);
      this.log.error(error);
      const failure = strings.messages.couldNotCommit(gitErrorText(error));
      const shown =
        (context.session !== undefined &&
          this.core.isActiveIn(context.session, context.root)) ||
        this.core.sessionShowing(context.root) !== undefined;
      if (shown) {
        context.post({
          type: 'commitResult',
          root: context.root,
          ok: false,
          error: failure,
        });
      } else {
        this.core.notify(context)('error', failure);
      }
      return;
    }
    const succeeded = {
      type: 'commitResult',
      root: context.root,
      ok: true,
    } as const;
    context.post(succeeded);
    if (
      context.session !== undefined &&
      !this.core.isActiveIn(context.session, context.root)
    ) {
      this.core.live(context.session)?.post(succeeded);
    }
    if (context.tab.hash === workingTreeHash && context.tab.area === 'staged') {
      context.tab.path = undefined;
      context.tab.paths = undefined;
      context.tab.area = undefined;
      this.core.rememberSelection(context);
      context.post({
        type: 'fileSelected',
        hash: workingTreeHash,
        path: undefined,
      });
    }
    await this.refreshes.refresh(context);
    if (context.tab.loadingHistory) {
      await context.tab.loadingHistory;
    }
    if (
      context.tab.hash === workingTreeHash &&
      context.tab.scanned !== undefined &&
      uncommittedCount(context.tab.scanned) === 0
    ) {
      await this.commitNavigation.showHead(context, picked);
    }
  }
}
