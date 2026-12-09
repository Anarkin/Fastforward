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
  | { readonly kind: 'abortRebase' };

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
    default:
      return ask satisfies never;
  }
}
