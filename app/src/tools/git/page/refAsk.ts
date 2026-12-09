import type { KeptTyped } from '../../../lib/page/viewFocus';
import type { Line } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { TabMessage } from '../shared/protocol';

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
    };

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
  | {
      readonly kind: 'renameBranch';
      readonly name: string;
      readonly typed?: KeptTyped | undefined;
    };

export interface RefConfirm {
  readonly title: string;
  readonly message: string;
  readonly lines: readonly Line[];
  readonly confirm: string;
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
    default:
      return ask satisfies never;
  }
}
