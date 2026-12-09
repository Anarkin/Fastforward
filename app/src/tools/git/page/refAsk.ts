import type { KeptTyped } from '../../../lib/page/viewFocus';
import { shortHash } from '../../../lib/shared/hashes';
import {
  hashed,
  named,
  type Line,
  type Value,
} from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type {
  CarryCheckoutTarget,
  HistoryTarget,
  MergeMode,
  RebaseMode,
  ResetMode,
  TabMessage,
} from '../shared/protocol';

export type RefAsk =
  | { readonly kind: 'deleteBranch'; readonly name: string }
  | { readonly kind: 'forceDeleteBranch'; readonly name: string }
  | {
      readonly kind: 'deleteRemoteBranch';
      readonly remote: string;
      readonly name: string;
    }
  | { readonly kind: 'deleteTag'; readonly name: string }
  | {
      readonly kind: 'deleteRemoteTag';
      readonly remote: string;
      readonly name: string;
    }
  | {
      readonly kind: 'dropStash';
      readonly name: string;
      readonly commit: string;
      readonly message: string;
    }
  | {
      readonly kind: 'dirtyCheckout';
      readonly target: CarryCheckoutTarget;
    }
  | {
      readonly kind: 'merge';
      readonly target: HistoryTarget;
      readonly mode: MergeMode;
      readonly current: Value;
    }
  | {
      readonly kind: 'rebase';
      readonly target: HistoryTarget;
      readonly mode: RebaseMode;
      readonly current: Value;
    }
  | {
      readonly kind: 'cherryPick';
      readonly commit: string;
      readonly current: Value;
    }
  | {
      readonly kind: 'revert';
      readonly commit: string;
      readonly current: Value;
    }
  | {
      readonly kind: 'reset';
      readonly commit: string;
      readonly mode: ResetMode;
      readonly current: Value;
    }
  | {
      readonly kind: 'removeWorktree';
      readonly targetRoot: string;
      readonly name: string;
      readonly missing: boolean;
    }
  | {
      readonly kind: 'forceRemoveWorktree';
      readonly targetRoot: string;
      readonly name: string;
    };

export interface AddWorktreeSource {
  readonly commit: string;
  readonly fromRef?: string | undefined;
  readonly refKind?: 'branch' | 'remote' | 'tag' | undefined;
  readonly remote?: string | undefined;
  readonly branchInUse?: boolean | undefined;
}

export type RefModal =
  | {
      readonly kind: 'createBranch';
      readonly commit: string;
      readonly fromRef?: string | undefined;
    }
  | {
      readonly kind: 'createTag';
      readonly commit: string;
      readonly fromRef?: string | undefined;
    }
  | ({ readonly kind: 'addWorktree' } & AddWorktreeSource)
  | {
      readonly kind: 'renameBranch';
      readonly name: string;
      readonly typed?: KeptTyped | undefined;
    }
  | { readonly kind: 'createStash' }
  | {
      readonly kind: 'stashBranch';
      readonly stashName: string;
      readonly stashCommit: string;
    };

export interface RefConfirm {
  readonly title: string;
  readonly message: string;
  readonly lines: readonly Line[];
  readonly confirm: string;
  readonly extra?:
    { readonly label: string; readonly message: TabMessage } | undefined;
}

function historyTargetValue(target: HistoryTarget): Value {
  return target.kind === 'commit'
    ? hashed(shortHash(target.hash))
    : named(target.name);
}

export function refConfirmContent(ask: RefAsk): RefConfirm {
  switch (ask.kind) {
    case 'deleteBranch':
      return {
        title: strings.refConfirm.deleteBranchTitle,
        message: strings.refConfirm.deleteBranchMessage,
        lines: strings.refConfirm.deleteBranchLines(ask.name),
        confirm: strings.refConfirm.deleteConfirm,
      };
    case 'forceDeleteBranch':
      return {
        title: strings.refConfirm.forceDeleteBranchTitle,
        message: strings.refConfirm.forceDeleteBranchMessage,
        lines: strings.refConfirm.deleteBranchLines(ask.name),
        confirm: strings.refConfirm.forceDeleteConfirm,
      };
    case 'deleteRemoteBranch':
      return {
        title: strings.refConfirm.deleteRemoteBranchTitle,
        message: strings.refConfirm.deleteRemoteBranchMessage,
        lines: strings.refConfirm.deleteRemoteBranchLines(ask.remote, ask.name),
        confirm: strings.refConfirm.deleteConfirm,
      };
    case 'deleteTag':
      return {
        title: strings.refConfirm.deleteTagTitle,
        message: strings.refConfirm.deleteTagMessage,
        lines: strings.refConfirm.deleteTagLines(ask.name),
        confirm: strings.refConfirm.deleteConfirm,
      };
    case 'deleteRemoteTag':
      return {
        title: strings.refConfirm.deleteRemoteTagTitle,
        message: strings.refConfirm.deleteRemoteTagMessage,
        lines: strings.refConfirm.deleteRemoteTagLines(ask.remote, ask.name),
        confirm: strings.refConfirm.deleteConfirm,
      };
    case 'dropStash':
      return {
        title: strings.stashConfirm.dropTitle,
        message: strings.stashConfirm.dropMessage,
        lines: strings.stashConfirm.dropLines(ask.name, ask.message),
        confirm: strings.stashConfirm.dropConfirm,
      };
    case 'dirtyCheckout':
      return {
        title: strings.stashConfirm.dirtyCheckoutTitle,
        message: strings.stashConfirm.dirtyCheckoutMessage,
        lines:
          ask.target.kind === 'commit'
            ? strings.stashConfirm.dirtyCheckoutHashLines(
                shortHash(ask.target.hash),
              )
            : strings.stashConfirm.dirtyCheckoutLines(ask.target.name),
        confirm: strings.stashConfirm.stashAndSwitch,
        extra: {
          label: strings.stashConfirm.stashSwitchAndPop,
          message: {
            type: 'carryCheckout',
            target: ask.target,
            action: 'stash-and-pop',
          },
        },
      };
    case 'merge':
      return {
        title:
          ask.mode === 'squash'
            ? strings.historyConfirm.mergeSquashTitle
            : ask.mode === 'no-ff'
              ? strings.historyConfirm.mergeNoFfTitle
              : strings.historyConfirm.mergeTitle,
        message:
          ask.mode === 'squash'
            ? strings.historyConfirm.mergeSquashMessage
            : ask.mode === 'no-ff'
              ? strings.historyConfirm.mergeNoFfMessage
              : strings.historyConfirm.mergeMessage,
        lines: strings.historyConfirm.mergeLines(
          ask.current,
          historyTargetValue(ask.target),
        ),
        confirm:
          ask.mode === 'squash'
            ? strings.historyConfirm.mergeSquashConfirm
            : strings.historyConfirm.mergeConfirm,
      };
    case 'rebase':
      return {
        title:
          ask.mode === 'autostash'
            ? strings.historyConfirm.rebaseAutostashTitle
            : strings.historyConfirm.rebaseTitle,
        message:
          ask.mode === 'autostash'
            ? strings.historyConfirm.rebaseAutostashMessage
            : strings.historyConfirm.rebaseMessage,
        lines: strings.historyConfirm.rebaseLines(
          ask.current,
          historyTargetValue(ask.target),
        ),
        confirm: strings.historyConfirm.rebaseConfirm,
      };
    case 'cherryPick':
      return {
        title: strings.historyConfirm.cherryPickTitle,
        message: strings.historyConfirm.cherryPickMessage,
        lines: strings.historyConfirm.commitLines(
          ask.current,
          hashed(shortHash(ask.commit)),
        ),
        confirm: strings.historyConfirm.cherryPickConfirm,
      };
    case 'revert':
      return {
        title: strings.historyConfirm.revertTitle,
        message: strings.historyConfirm.revertMessage,
        lines: strings.historyConfirm.commitLines(
          ask.current,
          hashed(shortHash(ask.commit)),
        ),
        confirm: strings.historyConfirm.revertConfirm,
      };
    case 'reset':
      return {
        title:
          ask.mode === 'hard'
            ? strings.historyConfirm.resetHardTitle
            : ask.mode === 'mixed'
              ? strings.historyConfirm.resetMixedTitle
              : strings.historyConfirm.resetSoftTitle,
        message:
          ask.mode === 'hard'
            ? strings.historyConfirm.resetHardMessage
            : ask.mode === 'mixed'
              ? strings.historyConfirm.resetMixedMessage
              : strings.historyConfirm.resetSoftMessage,
        lines: strings.historyConfirm.resetLines(
          ask.current,
          hashed(shortHash(ask.commit)),
        ),
        confirm:
          ask.mode === 'hard'
            ? strings.historyConfirm.resetHardConfirm
            : strings.historyConfirm.resetConfirm,
      };
    case 'removeWorktree':
      return {
        title: strings.worktree.removeTitle,
        message: ask.missing
          ? strings.worktree.removeMissingMessage
          : strings.worktree.removeMessage,
        lines: strings.worktree.removeLines(ask.name, ask.targetRoot),
        confirm: strings.worktree.removeConfirm,
      };
    case 'forceRemoveWorktree':
      return {
        title: strings.worktree.forceRemoveTitle,
        message: strings.worktree.forceRemoveMessage,
        lines: strings.worktree.removeLines(ask.name, ask.targetRoot),
        confirm: strings.worktree.forceRemoveConfirm,
      };
    default:
      return ask satisfies never;
  }
}

export function refAskMessage(ask: RefAsk): TabMessage {
  switch (ask.kind) {
    case 'deleteBranch':
      return { type: 'deleteBranch', name: ask.name };
    case 'forceDeleteBranch':
      return { type: 'deleteBranch', name: ask.name, force: true };
    case 'deleteRemoteBranch':
      return {
        type: 'deleteRemoteBranch',
        remote: ask.remote,
        name: ask.name,
      };
    case 'deleteTag':
      return { type: 'deleteTag', name: ask.name };
    case 'deleteRemoteTag':
      return { type: 'deleteRemoteTag', remote: ask.remote, name: ask.name };
    case 'dropStash':
      return { type: 'dropStash', name: ask.name, commit: ask.commit };
    case 'dirtyCheckout':
      return { type: 'carryCheckout', target: ask.target, action: 'stash' };
    case 'merge':
      return { type: 'merge', target: ask.target, mode: ask.mode };
    case 'rebase':
      return { type: 'rebase', target: ask.target, mode: ask.mode };
    case 'cherryPick':
      return { type: 'cherryPick', commit: ask.commit };
    case 'revert':
      return { type: 'revert', commit: ask.commit };
    case 'reset':
      return { type: 'reset', commit: ask.commit, mode: ask.mode };
    case 'removeWorktree':
      return { type: 'removeWorktree', targetRoot: ask.targetRoot };
    case 'forceRemoveWorktree':
      return {
        type: 'removeWorktree',
        targetRoot: ask.targetRoot,
        force: true,
      };
    default:
      return ask satisfies never;
  }
}
