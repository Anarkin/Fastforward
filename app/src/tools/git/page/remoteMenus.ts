import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import { strings } from '../../../lib/shared/strings';
import type {
  InProgressKind,
  PullMode,
  RefInfo,
  Tracking,
} from '../shared/protocol';
import type { PushAsk, RemoteAsk } from './remoteAsk';
import type { GitState } from './state';

export function remoteUpstreamOf(
  refs: readonly RefInfo[],
  upstream: string,
): RefInfo | undefined {
  return refs.find((ref) => ref.kind === 'remote' && ref.name === upstream);
}

interface PullMenuOptions {
  readonly tracking: Tracking | undefined;
  readonly checkedOut: boolean;
  readonly elsewhere: boolean;
  readonly inProgress: InProgressKind | undefined;
  readonly running: boolean;
  readonly onPull: (mode: PullMode) => void;
}

export function pullMenuItems({
  tracking,
  checkedOut,
  elsewhere,
  inProgress,
  running,
  onPull,
}: PullMenuOptions): ContextMenuItem[] {
  const tracked = tracking !== undefined && !('gone' in tracking);
  const diverged = tracked && tracking.ahead > 0 && tracking.behind > 0;
  const blocked =
    running || !tracked || (checkedOut && inProgress !== undefined);
  return [
    {
      label: strings.remoteMenu.pullFastForward,
      disabled: blocked || diverged || (!checkedOut && elsewhere),
      onClick: () => onPull('fast-forward'),
    },
    {
      label: strings.remoteMenu.pullMerge,
      disabled: blocked || !checkedOut,
      onClick: () => onPull('merge'),
    },
    {
      label: strings.remoteMenu.pullRebase,
      disabled: blocked || !checkedOut,
      onClick: () => onPull('rebase'),
    },
    {
      label: strings.remoteMenu.pullRebaseAutostash,
      disabled: blocked || !checkedOut,
      onClick: () => onPull('rebase-autostash'),
    },
  ];
}

interface PushMenuOptions {
  readonly branch: string;
  readonly tracking: Tracking | undefined;
  readonly push?: Tracking | undefined;
  readonly refs: readonly RefInfo[];
  readonly remotes: readonly string[];
  readonly running: boolean;
  readonly onPush: (ask?: PushAsk) => void;
  readonly onAskForce: (ask: Extract<RemoteAsk, { kind: 'forcePush' }>) => void;
}

export function pushMenuItems({
  branch,
  tracking,
  push,
  refs,
  remotes,
  running,
  onPush,
  onAskForce,
}: PushMenuOptions): ContextMenuItem[] {
  if (tracking === undefined || 'gone' in tracking) {
    const publishItems: ContextMenuItem[] =
      remotes.length === 0
        ? [{ label: strings.remoteMenu.noRemote, disabled: true }]
        : remotes.map((remote) => ({
            label: strings.remoteMenu.publishTo(remote),
            disabled: running,
            onClick: () => onPush({ remote }),
          }));
    return [
      ...publishItems,
      { separator: true },
      { label: strings.remoteMenu.forcePush, disabled: true },
      { label: strings.remoteMenu.forcePushNoLease, disabled: true },
    ];
  }
  const destination = push ?? tracking;
  if ('gone' in destination) {
    return [
      {
        label: strings.remoteMenu.pushNormal,
        disabled: running,
        onClick: () => onPush(),
      },
      { separator: true },
      { label: strings.remoteMenu.forcePush, disabled: true },
      { label: strings.remoteMenu.forcePushNoLease, disabled: true },
    ];
  }
  const { upstream, ahead, behind } = destination;
  const upstreamCommit = remoteUpstreamOf(refs, upstream)?.commit;
  const upToDate = ahead === 0 && behind === 0;
  return [
    {
      label: strings.remoteMenu.pushNormal,
      disabled: running || ahead === 0 || behind > 0,
      onClick: () => onPush(),
    },
    { separator: true },
    {
      label: strings.remoteMenu.forcePush,
      disabled: running || upToDate || upstreamCommit === undefined,
      onClick: () =>
        onAskForce({
          kind: 'forcePush',
          branch,
          upstream,
          behind,
          mode: 'force-with-lease',
          expectedCommit: upstreamCommit,
        }),
    },
    {
      label: strings.remoteMenu.forcePushNoLease,
      disabled: running || upToDate,
      onClick: () =>
        onAskForce({
          kind: 'forcePush',
          branch,
          upstream,
          behind,
          mode: 'force',
        }),
    },
  ];
}

export interface BranchRemoteContext {
  readonly refs: readonly RefInfo[];
  readonly head: string | undefined;
  readonly remotes: readonly string[];
  readonly elsewhere: ReadonlySet<string>;
  readonly inProgress: InProgressKind | undefined;
  readonly pulling: boolean;
  readonly pushing: boolean;
  readonly pullingBranch: readonly string[];
  readonly pushingBranch: readonly string[];
  readonly pushingTag: readonly string[];
  readonly tagRemote: string | undefined;
  readonly tagsOnRemote: ReadonlySet<string>;
  readonly pull: (mode?: PullMode) => void;
  readonly pullBranch: (name: string, mode?: PullMode) => void;
  readonly push: (ask?: PushAsk) => void;
  readonly pushBranch: (name: string, ask?: PushAsk) => void;
  readonly pushTag: (name: string) => void;
  readonly askRemote: (ask: RemoteAsk) => void;
}

export function remoteContextOf(state: GitState): BranchRemoteContext {
  const {
    repository,
    pulling,
    pushing,
    pullingBranch,
    pushingBranch,
    pushingTag,
  } = state.tab;
  return {
    refs: repository?.refs ?? [],
    head: repository?.head,
    remotes: repository?.remotes ?? [],
    elsewhere: state.elsewhere,
    inProgress: repository?.inProgress,
    pulling,
    pushing,
    pullingBranch,
    pushingBranch,
    pushingTag,
    tagRemote: repository?.tagRemote,
    tagsOnRemote: state.tagsOnRemote,
    pull: state.pull,
    pullBranch: state.pullBranch,
    push: state.push,
    pushBranch: state.pushBranch,
    pushTag: state.pushTag,
    askRemote: state.askRemote,
  };
}

export function branchRemoteMenuItems(
  action: 'pull' | 'push',
  branch: string,
  context: BranchRemoteContext,
): ContextMenuItem[] {
  const checkedOut = context.head === branch;
  const branchRef = context.refs.find(
    (ref) => ref.kind === 'branch' && ref.name === branch,
  );
  const tracking = branchRef?.tracking;
  if (action === 'pull') {
    const running = checkedOut
      ? context.pulling
      : context.pullingBranch.includes(branch);
    return pullMenuItems({
      tracking,
      checkedOut,
      elsewhere: context.elsewhere.has(branch),
      inProgress: context.inProgress,
      running,
      onPull: (mode) =>
        checkedOut ? context.pull(mode) : context.pullBranch(branch, mode),
    });
  }
  const running = checkedOut
    ? context.pushing
    : context.pushingBranch.includes(branch);
  return pushMenuItems({
    branch,
    tracking,
    push: branchRef?.push,
    refs: context.refs,
    remotes: context.remotes,
    running,
    onPush: (ask) =>
      checkedOut ? context.push(ask) : context.pushBranch(branch, ask),
    onAskForce: context.askRemote,
  });
}
