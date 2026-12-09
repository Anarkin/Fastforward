import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import { shortHash } from '../../../lib/shared/hashes';
import { hashed, named, type Value } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type {
  Bookmark,
  HistoryTarget,
  InProgressKind,
  RefInfo,
} from '../shared/protocol';
import type { RefAsk } from './refAsk';

export interface HistoryMenuOptions {
  readonly target: Bookmark;
  readonly foundRef: RefInfo | undefined;
  readonly head: string | undefined;
  readonly headCommit: string | undefined;
  readonly inProgress: InProgressKind | undefined;
  readonly operating: boolean;
  readonly askRef: (ask: RefAsk) => void;
}

function historyTargetOf(
  target: Bookmark,
  foundRef: RefInfo | undefined,
): HistoryTarget | undefined {
  if (target.kind === 'commit') {
    return { kind: 'commit', hash: target.name };
  }
  if (foundRef === undefined || foundRef.kind === 'remote-tag') {
    return undefined;
  }
  return { kind: foundRef.kind, name: foundRef.name };
}

function currentValueOf(
  head: string | undefined,
  headCommit: string | undefined,
): Value | undefined {
  if (head !== undefined) {
    return named(head);
  }
  if (headCommit !== undefined) {
    return hashed(shortHash(headCommit));
  }
  return undefined;
}

export function historyMenuItemsOf({
  target,
  foundRef,
  head,
  headCommit,
  inProgress,
  operating,
  askRef,
}: HistoryMenuOptions): ContextMenuItem[] {
  const current = currentValueOf(head, headCommit);
  const targetCommit =
    target.kind === 'commit' ? target.name : foundRef?.commit;
  const historyTarget = historyTargetOf(target, foundRef);
  const blocked =
    current === undefined ||
    headCommit === undefined ||
    inProgress !== undefined ||
    operating ||
    targetCommit === undefined ||
    historyTarget === undefined;
  const sameAsHead =
    targetCommit === headCommit ||
    (foundRef?.kind === 'branch' && foundRef.name === head);
  const mergeOrRebaseBlocked = blocked || sameAsHead;
  const mergeItem: ContextMenuItem = mergeOrRebaseBlocked
    ? { label: strings.historyMenu.merge, disabled: true, submenu: [] }
    : {
        label: strings.historyMenu.merge,
        submenu: [
          {
            label: strings.historyMenu.mergeDefault,
            onClick: () =>
              askRef({
                kind: 'merge',
                target: historyTarget,
                mode: 'default',
                current,
              }),
          },
          {
            label: strings.historyMenu.mergeNoFf,
            onClick: () =>
              askRef({
                kind: 'merge',
                target: historyTarget,
                mode: 'no-ff',
                current,
              }),
          },
          {
            label: strings.historyMenu.mergeSquash,
            onClick: () =>
              askRef({
                kind: 'merge',
                target: historyTarget,
                mode: 'squash',
                current,
              }),
          },
        ],
      };
  const rebaseItem: ContextMenuItem = mergeOrRebaseBlocked
    ? { label: strings.historyMenu.rebase, disabled: true, submenu: [] }
    : {
        label: strings.historyMenu.rebase,
        submenu: [
          {
            label: strings.historyMenu.rebaseDefault,
            onClick: () =>
              askRef({
                kind: 'rebase',
                target: historyTarget,
                mode: 'default',
                current,
              }),
          },
          {
            label: strings.historyMenu.rebaseAutostash,
            onClick: () =>
              askRef({
                kind: 'rebase',
                target: historyTarget,
                mode: 'autostash',
                current,
              }),
          },
        ],
      };
  const cherryPickItem: ContextMenuItem = mergeOrRebaseBlocked
    ? { label: strings.historyMenu.cherryPick, disabled: true }
    : {
        label: strings.historyMenu.cherryPick,
        onClick: () =>
          askRef({ kind: 'cherryPick', commit: targetCommit, current }),
      };
  const revertItem: ContextMenuItem = blocked
    ? { label: strings.historyMenu.revert, disabled: true }
    : {
        label: strings.historyMenu.revert,
        onClick: () =>
          askRef({ kind: 'revert', commit: targetCommit, current }),
      };
  const resetItem: ContextMenuItem = mergeOrRebaseBlocked
    ? { label: strings.historyMenu.reset, disabled: true, submenu: [] }
    : {
        label: strings.historyMenu.reset,
        submenu: [
          {
            label: strings.historyMenu.resetSoft,
            onClick: () =>
              askRef({
                kind: 'reset',
                commit: targetCommit,
                mode: 'soft',
                current,
              }),
          },
          {
            label: strings.historyMenu.resetMixed,
            onClick: () =>
              askRef({
                kind: 'reset',
                commit: targetCommit,
                mode: 'mixed',
                current,
              }),
          },
          { separator: true },
          {
            label: strings.historyMenu.resetHard,
            onClick: () =>
              askRef({
                kind: 'reset',
                commit: targetCommit,
                mode: 'hard',
                current,
              }),
          },
        ],
      };
  return [
    { separator: true },
    mergeItem,
    rebaseItem,
    cherryPickItem,
    revertItem,
    resetItem,
  ];
}
