import { shortHash } from '../../../lib/shared/hashes';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { maxCommitMessage, type CommitDetails } from '../shared/protocol';

export const firstLineLimit = 72;

export interface CommitDraft {
  readonly text: string;
  readonly savedDraft?: string | undefined;
  readonly amend: boolean;
  readonly noVerify: boolean;
  readonly userEdited: boolean;
}

export const emptyCommitDraft: CommitDraft = {
  text: '',
  amend: false,
  noVerify: false,
  userEdited: false,
};

export function hasCommitDraft(draft: CommitDraft | undefined): boolean {
  return (
    draft !== undefined &&
    (draft.text !== '' ||
      draft.savedDraft !== undefined ||
      draft.amend ||
      draft.noVerify)
  );
}

export function withCommitMessage(
  draft: CommitDraft,
  text: string,
): CommitDraft {
  return { ...draft, text, userEdited: true };
}

export function withCommitAmend(
  draft: CommitDraft,
  amend: boolean,
  headMessage: string | undefined,
  prefillMessage?: string,
): CommitDraft {
  if (amend === draft.amend) {
    return draft;
  }
  if (amend) {
    return {
      ...draft,
      amend: true,
      savedDraft: draft.userEdited ? draft.text : undefined,
      text: headMessage ?? '',
      userEdited: false,
    };
  }
  return {
    ...draft,
    amend: false,
    text: draft.savedDraft ?? prefillMessage ?? '',
    savedDraft: undefined,
    userEdited: draft.savedDraft !== undefined,
  };
}

export function withCommitNoVerify(
  draft: CommitDraft,
  noVerify: boolean,
): CommitDraft {
  return { ...draft, noVerify };
}

export function withCommitInfo(
  draft: CommitDraft,
  info: CommitDetails,
): CommitDraft {
  let next = draft;
  if (
    next.amend &&
    (info.headCommit === undefined || info.merging || info.rebasing)
  ) {
    next = {
      ...next,
      amend: false,
      text: next.savedDraft ?? info.prefillMessage ?? '',
      savedDraft: undefined,
      userEdited: next.savedDraft !== undefined,
    };
  }
  if (!next.amend && !next.userEdited) {
    const prefill = info.prefillMessage ?? '';
    return next.text === prefill ? next : { ...next, text: prefill };
  }
  if (next.amend && !next.userEdited && info.headMessage !== undefined) {
    return next.text === info.headMessage
      ? next
      : { ...next, text: info.headMessage };
  }
  return next;
}

export function firstLineLength(text: string): number {
  const lineBreak = text.search(/\r?\n/);
  return lineBreak === -1 ? text.length : lineBreak;
}

export interface CommitSummary {
  readonly summary: Sentence;
  readonly stagedCount: number;
  readonly hasConflicts: boolean;
  readonly merging: boolean;
  readonly rebasing: boolean;
  readonly canAmend: boolean;
  readonly amendDisabledReason: string | undefined;
}

export function commitTargetSummary(
  info: CommitDetails | undefined,
  fallback: {
    readonly branch: string | undefined;
    readonly headCommit: string | undefined;
    readonly stagedCount: number;
  },
): CommitSummary {
  const branch = info ? info.branch : fallback.branch;
  const headCommit = info ? info.headCommit : fallback.headCommit;
  const stagedCount = info ? info.stagedCount : fallback.stagedCount;
  const hasConflicts = info?.hasConflicts ?? false;
  const merging = info?.merging ?? false;
  const rebasing = info?.rebasing ?? false;
  const canAmend = headCommit !== undefined && !merging && !rebasing;
  const amendDisabledReason = merging
    ? strings.commit.amendDuringMerge
    : rebasing
      ? strings.commit.rebasingPreventCommit
      : headCommit === undefined
        ? strings.commit.amendNeedsHead
        : undefined;
  const target =
    branch !== undefined
      ? ({ kind: 'branch', name: branch } as const)
      : headCommit !== undefined
        ? ({ kind: 'detached', hash: shortHash(headCommit) } as const)
        : ({ kind: 'unborn' } as const);
  return {
    summary: strings.commit.summary(target, merging, stagedCount, hasConflicts),
    stagedCount,
    hasConflicts,
    merging,
    rebasing,
    canAmend,
    amendDisabledReason,
  };
}

export function canSubmitCommit(
  draft: CommitDraft,
  info: CommitDetails | undefined,
  summary: CommitSummary,
  committing: boolean,
): boolean {
  return (
    !committing &&
    info !== undefined &&
    !summary.hasConflicts &&
    !summary.rebasing &&
    draft.text.trim() !== '' &&
    draft.text.length <= maxCommitMessage &&
    (draft.amend || summary.stagedCount > 0 || summary.merging)
  );
}
