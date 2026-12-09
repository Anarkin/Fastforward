import {
  aheadBehind,
  fastForward,
  mergeUpstream,
  moveBranch,
  readUpstream,
  rebaseUpstream,
} from './branches';
import { strings } from '../../../lib/shared/strings';
import type { Log } from '../../../lib/main/log';
import type { PullMode } from '../shared/protocol';
import { hasUnmergedEntries, readInProgress } from './inProgressOps';
import {
  foundUpstream,
  reportFailure,
  say,
  type Notify,
  type RepositoryAt,
} from './operations';

export type PullResult = 'pulled' | 'conflicts' | 'unchanged';

export async function canPull(
  log: Log,
  notify: Notify,
  { gitPath, root }: RepositoryAt,
  branchNamed?: string,
  mode: PullMode = 'fast-forward',
): Promise<boolean> {
  try {
    if (branchNamed !== undefined) {
      if (mode !== 'fast-forward') {
        say(log, notify, strings.messages.pullNeedsCheckout(branchNamed));
        return false;
      }
    } else {
      const active = await readInProgress(gitPath, root);
      if (active !== undefined) {
        say(log, notify, strings.messages.operationInProgress(active));
        return false;
      }
      if (await hasUnmergedEntries(gitPath, root)) {
        say(log, notify, strings.messages.resolveConflictsBeforePull);
        return false;
      }
    }
    const upstream = await readUpstream(gitPath, root, branchNamed);
    if (upstream.kind === 'detached' || upstream.kind === 'none') {
      foundUpstream(notify, upstream);
      return false;
    }
    return true;
  } catch (error) {
    reportPullFailure(log, notify, error);
    return false;
  }
}

export async function pullFromUpstream(
  log: Log,
  notify: Notify,
  { gitPath, root }: RepositoryAt,
  branchNamed?: string,
  mode: PullMode = 'fast-forward',
): Promise<PullResult> {
  try {
    if (branchNamed !== undefined) {
      if (mode !== 'fast-forward') {
        say(log, notify, strings.messages.pullNeedsCheckout(branchNamed));
        return 'unchanged';
      }
    } else {
      const active = await readInProgress(gitPath, root);
      if (active !== undefined) {
        say(log, notify, strings.messages.operationInProgress(active));
        return 'unchanged';
      }
      if (await hasUnmergedEntries(gitPath, root)) {
        say(log, notify, strings.messages.resolveConflictsBeforePull);
        return 'unchanged';
      }
    }
    const upstream = foundUpstream(
      notify,
      await readUpstream(gitPath, root, branchNamed),
    );
    if (!upstream) {
      return 'unchanged';
    }
    const { branch, ref: upstreamRef, name, commit } = upstream;
    const { ahead, behind } = await aheadBehind(
      gitPath,
      root,
      `refs/heads/${branch}`,
      commit,
    );
    if (behind === 0) {
      say(
        log,
        notify,
        ahead === 0
          ? strings.messages.upToDateWith(branch, name)
          : strings.messages.aheadOf(branch, name),
      );
      return 'unchanged';
    }
    if (branchNamed !== undefined) {
      if (ahead > 0) {
        say(log, notify, strings.messages.cannotFastForward(branch, name));
        return 'unchanged';
      }
      const moved = await moveBranch(gitPath, root, branchNamed, commit);
      if (moved !== 'moved') {
        say(
          log,
          notify,
          moved === 'inUse'
            ? strings.messages.branchInUse(branch)
            : strings.messages.cannotFastForward(branch, name),
        );
        return 'unchanged';
      }
      log.info(strings.log.fastForwarded(branch, name));
      return 'pulled';
    }
    if (mode === 'fast-forward') {
      if (ahead > 0) {
        say(log, notify, strings.messages.cannotFastForward(branch, name));
        return 'unchanged';
      }
      await fastForward(gitPath, root, commit);
      log.info(strings.log.fastForwarded(branch, name));
      return 'pulled';
    }
    if (mode === 'merge') {
      if (ahead === 0) {
        await fastForward(gitPath, root, commit);
        log.info(strings.log.fastForwarded(branch, name));
        return 'pulled';
      }
      try {
        await mergeUpstream(gitPath, root, upstreamRef);
      } catch (error) {
        if ((await readInProgress(gitPath, root)) === 'merge') {
          say(log, notify, strings.messages.pullConflicts(branch, name));
          return 'conflicts';
        }
        throw error;
      }
      log.info(strings.log.mergedUpstream(branch, name));
      return 'pulled';
    }
    const autostash = mode === 'rebase-autostash';
    if (!autostash && ahead === 0) {
      await fastForward(gitPath, root, commit);
      log.info(strings.log.fastForwarded(branch, name));
      return 'pulled';
    }
    try {
      await rebaseUpstream(gitPath, root, commit, autostash);
    } catch (error) {
      if ((await readInProgress(gitPath, root)) === 'rebase') {
        say(log, notify, strings.messages.pullRebaseConflicts(branch, name));
        return 'conflicts';
      }
      if (autostash && (await hasUnmergedEntries(gitPath, root))) {
        say(log, notify, strings.messages.pullAutostashConflicts(branch, name));
        return 'conflicts';
      }
      throw error;
    }
    if (autostash && (await hasUnmergedEntries(gitPath, root))) {
      say(log, notify, strings.messages.pullAutostashConflicts(branch, name));
      return 'conflicts';
    }
    log.info(strings.log.rebasedUpstream(branch, name));
    return 'pulled';
  } catch (error) {
    reportPullFailure(log, notify, error);
    return 'unchanged';
  }
}

function reportPullFailure(log: Log, notify: Notify, error: unknown): void {
  reportFailure(
    log,
    notify,
    strings.log.pullFailed,
    strings.messages.couldNotPull,
    error,
  );
}
