import type { Line } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { PushMode, TabMessage } from '../shared/protocol';

export interface PushAsk {
  readonly mode?: PushMode | undefined;
  readonly expectedCommit?: string | undefined;
  readonly remote?: string | undefined;
}

export function pushFields(ask?: PushAsk): {
  readonly mode?: PushMode;
  readonly expectedCommit?: string;
  readonly remote?: string;
} {
  return {
    ...(ask?.mode !== undefined && { mode: ask.mode }),
    ...(ask?.expectedCommit !== undefined && {
      expectedCommit: ask.expectedCommit,
    }),
    ...(ask?.remote !== undefined && { remote: ask.remote }),
  };
}

export type RemoteAsk =
  | {
      readonly kind: 'forcePush';
      readonly branch: string;
      readonly upstream: string;
      readonly behind: number;
      readonly mode: 'force-with-lease' | 'force';
      readonly expectedCommit?: string | undefined;
    }
  | { readonly kind: 'abortMerge' }
  | { readonly kind: 'skipRebase' }
  | { readonly kind: 'abortRebase' }
  | { readonly kind: 'skipCherryPick' }
  | { readonly kind: 'abortCherryPick' }
  | { readonly kind: 'skipRevert' }
  | { readonly kind: 'abortRevert' };

export interface RemoteConfirm {
  readonly title: string;
  readonly message: string;
  readonly lines: readonly Line[];
  readonly confirm: string;
}

export function remoteConfirmContent(ask: RemoteAsk): RemoteConfirm {
  switch (ask.kind) {
    case 'forcePush':
      return {
        title:
          ask.mode === 'force-with-lease'
            ? strings.remoteConfirm.forcePushTitle
            : strings.remoteConfirm.forcePushNoLeaseTitle,
        message:
          ask.mode === 'force-with-lease'
            ? strings.remoteConfirm.forcePushMessage(ask.behind)
            : strings.remoteConfirm.forcePushNoLeaseMessage(ask.behind),
        lines: strings.remoteConfirm.forcePushLines(ask.branch, ask.upstream),
        confirm: strings.remoteConfirm.forcePushConfirm,
      };
    case 'abortMerge':
      return {
        title: strings.remoteConfirm.abortMergeTitle,
        message: strings.remoteConfirm.abortMergeMessage,
        lines: [],
        confirm: strings.remoteConfirm.abortMergeConfirm,
      };
    case 'skipRebase':
      return {
        title: strings.remoteConfirm.skipRebaseTitle,
        message: strings.remoteConfirm.skipRebaseMessage,
        lines: [],
        confirm: strings.remoteConfirm.skipRebaseConfirm,
      };
    case 'abortRebase':
      return {
        title: strings.remoteConfirm.abortRebaseTitle,
        message: strings.remoteConfirm.abortRebaseMessage,
        lines: [],
        confirm: strings.remoteConfirm.abortRebaseConfirm,
      };
    case 'skipCherryPick':
      return {
        title: strings.remoteConfirm.skipCherryPickTitle,
        message: strings.remoteConfirm.skipCherryPickMessage,
        lines: [],
        confirm: strings.remoteConfirm.skipCherryPickConfirm,
      };
    case 'abortCherryPick':
      return {
        title: strings.remoteConfirm.abortCherryPickTitle,
        message: strings.remoteConfirm.abortCherryPickMessage,
        lines: [],
        confirm: strings.remoteConfirm.abortCherryPickConfirm,
      };
    case 'skipRevert':
      return {
        title: strings.remoteConfirm.skipRevertTitle,
        message: strings.remoteConfirm.skipRevertMessage,
        lines: [],
        confirm: strings.remoteConfirm.skipRevertConfirm,
      };
    case 'abortRevert':
      return {
        title: strings.remoteConfirm.abortRevertTitle,
        message: strings.remoteConfirm.abortRevertMessage,
        lines: [],
        confirm: strings.remoteConfirm.abortRevertConfirm,
      };
    default:
      return ask satisfies never;
  }
}

export function remoteAskMessage(ask: RemoteAsk): TabMessage {
  switch (ask.kind) {
    case 'forcePush':
      return {
        type: 'pushBranch',
        name: ask.branch,
        mode: ask.mode,
        ...(ask.expectedCommit !== undefined && {
          expectedCommit: ask.expectedCommit,
        }),
      };
    case 'abortMerge':
      return { type: 'finishOperation', kind: 'merge', step: 'abort' };
    case 'skipRebase':
      return { type: 'finishOperation', kind: 'rebase', step: 'skip' };
    case 'abortRebase':
      return { type: 'finishOperation', kind: 'rebase', step: 'abort' };
    case 'skipCherryPick':
      return { type: 'finishOperation', kind: 'cherry-pick', step: 'skip' };
    case 'abortCherryPick':
      return { type: 'finishOperation', kind: 'cherry-pick', step: 'abort' };
    case 'skipRevert':
      return { type: 'finishOperation', kind: 'revert', step: 'skip' };
    case 'abortRevert':
      return { type: 'finishOperation', kind: 'revert', step: 'abort' };
    default:
      return ask satisfies never;
  }
}
