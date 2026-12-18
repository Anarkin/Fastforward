import { aheadBehind, fastForward, onNoRef, readUpstream } from './branches';
import { readHead, readRefs } from './refReads';
import { checkoutNewBranch, switchToBranch, switchToCommit } from './switches';
import type { CheckoutTarget } from '../shared/protocol';
import { shortHash } from '../../../lib/shared/hashes';
import { hasRef, localBranchOf } from '../shared/refNames';
import { strings } from '../../../lib/shared/strings';
import type { Log } from '../../../lib/main/log';
import {
  reportFailure,
  say,
  type Notify,
  type RepositoryAt,
} from './operations';
import { detachedHead } from './refs';
import { runGit } from './run';
import { isStashableDirtyCheckout } from './stashOps';
import type { RefInfo } from '../shared/protocol';
import type { Sentence } from '../../../lib/shared/sentences';

export type CheckoutOutcome = 'checkedOut' | 'dirty' | 'failed';

export type RemoteCheckoutPlan =
  | { readonly kind: 'switch'; readonly local: string }
  | { readonly kind: 'create'; readonly local: string }
  | { readonly kind: 'blocked'; readonly message: Sentence };

export async function planRemoteCheckout(
  gitPath: string,
  root: string,
  refs: readonly RefInfo[],
  remoteName: string,
): Promise<RemoteCheckoutPlan> {
  const local = localBranchOf(refs, remoteName);
  if (hasRef(refs, { kind: 'branch', name: local })) {
    const upstream = await readUpstream(gitPath, root, local);
    if (
      upstream.kind !== 'found' ||
      upstream.remote === '.' ||
      upstream.ref !== `refs/remotes/${remoteName}`
    ) {
      return {
        kind: 'blocked',
        message: strings.messages.branchTracksAnother(
          local,
          remoteName,
          upstream.kind === 'found' || upstream.kind === 'gone'
            ? upstream.name
            : undefined,
        ),
      };
    }
    return { kind: 'switch', local };
  }
  const alike = await branchAlikeBut(gitPath, root, refs, local);
  if (alike !== undefined) {
    return {
      kind: 'blocked',
      message: strings.messages.branchAlikeButCase(local, remoteName, alike),
    };
  }
  return { kind: 'create', local };
}

export async function checkout(
  log: Log,
  notify: Notify,
  at: RepositoryAt,
  target: CheckoutTarget,
  options: { readonly offerDirty?: () => boolean } = {},
): Promise<CheckoutOutcome> {
  const { gitPath, root } = at;
  const label = target.kind === 'commit' ? target.hash : target.name;
  try {
    const before = await readHead(gitPath, root);
    if (target.kind === 'remote') {
      const { refs } = await readRefs(gitPath, root);
      const plan = await planRemoteCheckout(gitPath, root, refs, target.name);
      if (plan.kind === 'blocked') {
        say(log, notify, plan.message);
        return 'failed';
      }
      if (plan.kind === 'switch') {
        await switchToBranch(gitPath, root, plan.local);
        log.info(strings.log.checkedOut.branch(plan.local));
        await catchUp(log, notify, at, plan.local, target.name);
      } else {
        await checkoutNewBranch(
          gitPath,
          root,
          plan.local,
          `refs/remotes/${target.name}`,
        );
        log.info(strings.log.checkedOutNewBranch(plan.local, target.name));
      }
    } else if (target.kind === 'branch') {
      await switchToBranch(gitPath, root, target.name);
      log.info(strings.log.checkedOut.branch(target.name));
    } else {
      await switchToCommit(
        gitPath,
        root,
        target.kind === 'commit' ? target.hash : `refs/tags/${target.name}`,
      );
      log.info(strings.log.checkedOut[target.kind](label));
    }
    const detached = detachedHead(before);
    if (detached) {
      await sayLeftBehind(log, notify, at, detached);
    }
    return 'checkedOut';
  } catch (error) {
    if (
      options.offerDirty !== undefined &&
      (await isStashableDirtyCheckout(gitPath, root, error)) &&
      options.offerDirty()
    ) {
      return 'dirty';
    }
    reportFailure(
      log,
      notify,
      strings.log.checkoutFailed[target.kind](label),
      (reason) =>
        strings.messages.couldNotCheckOut(
          target.kind === 'commit' ? shortHash(label) : label,
          reason,
          target.kind === 'commit',
        ),
      error,
    );
    return 'failed';
  }
}

async function branchAlikeBut(
  gitPath: string,
  root: string,
  refs: readonly RefInfo[],
  local: string,
): Promise<string | undefined> {
  const alike = refs.find(
    (ref) =>
      ref.kind === 'branch' && ref.name.toLowerCase() === local.toLowerCase(),
  )?.name;
  if (alike === undefined) {
    return undefined;
  }
  const ignoresCase = await runGit(
    gitPath,
    root,
    ['config', '--type=bool', '--get', 'core.ignorecase'],
    { okExitCodes: [0, 1] },
  );
  return ignoresCase.trim() === 'true' ? alike : undefined;
}

const namedLeftBehind = 5;

export async function sayLeftBehind(
  log: Log,
  notify: Notify,
  { gitPath, root }: RepositoryAt,
  commit: string,
): Promise<void> {
  let left: string[];
  try {
    left = await onNoRef(gitPath, root, commit);
  } catch (error) {
    log.error(strings.log.listingLeftBehindFailed);
    log.error(error);
    return;
  }
  if (left.length === 0) {
    return;
  }
  say(
    log,
    notify,
    strings.messages.leftBehind(
      left.length,
      left.slice(0, namedLeftBehind).map(shortHash),
      left.length - namedLeftBehind,
    ),
  );
}

async function catchUp(
  log: Log,
  notify: Notify,
  { gitPath, root }: RepositoryAt,
  local: string,
  remote: string,
): Promise<void> {
  try {
    const { ahead, behind } = await aheadBehind(
      gitPath,
      root,
      `refs/heads/${local}`,
      `refs/remotes/${remote}`,
    );
    if (behind === 0) {
      return;
    }
    if (ahead > 0) {
      log.info(strings.log.diverged(local, remote));
      notify('info', strings.messages.diverged(local, remote));
      return;
    }
    if ((await readHead(gitPath, root))?.name !== local) {
      log.info(strings.log.notCheckedOut(local));
      return;
    }
    await fastForward(gitPath, root, `refs/remotes/${remote}`);
    log.info(strings.log.fastForwarded(local, remote));
  } catch (error) {
    reportFailure(
      log,
      notify,
      strings.log.fastForwardFailed(local, remote),
      (reason) => strings.messages.couldNotFastForward(local, remote, reason),
      error,
    );
  }
}
