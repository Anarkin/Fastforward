import { shortHash } from '../../../lib/shared/hashes';
import { strings } from '../../../lib/shared/strings';
import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import type { Bookmark, CheckoutTarget, RefInfo } from '../shared/protocol';
import {
  findRef,
  hasRef,
  remoteDeleteKey,
  withoutRemote,
} from '../shared/refNames';
import { checkoutCommit, checkoutRef } from './checkout';
import { historyMenuItemsOf } from './historyMenus';
import type { RefMenuContext } from './refSlice';
import { branchRemoteMenuItems, type BranchRemoteContext } from './remoteMenus';

const hasEnabled = (items: readonly ContextMenuItem[]) =>
  items.some((item) => !('separator' in item) && !item.disabled);

function deleteItemOf(
  target: Bookmark,
  ref: RefInfo | undefined,
  head: string | undefined,
  elsewhere: ReadonlySet<string>,
  refOps: RefMenuContext,
): ContextMenuItem {
  if (ref === undefined || target.kind === 'commit') {
    return { label: strings.refMenu.delete, disabled: true };
  }
  switch (ref.kind) {
    case 'branch':
      return {
        label: strings.refMenu.delete,
        disabled: ref.name === head || elsewhere.has(ref.name),
        onClick: () => refOps.askRef({ kind: 'deleteBranch', name: ref.name }),
      };
    case 'remote': {
      const { remote } = ref;
      return {
        label: strings.refMenu.delete,
        disabled:
          remote === undefined ||
          refOps.deletingRemote.includes(remoteDeleteKey('remote', ref.name)),
        ...(remote !== undefined && {
          onClick: () =>
            refOps.askRef({
              kind: 'deleteRemoteBranch',
              remote,
              name: withoutRemote(ref.name, remote),
            }),
        }),
      };
    }
    case 'tag':
      return {
        label: strings.refMenu.delete,
        onClick: () => refOps.askRef({ kind: 'deleteTag', name: ref.name }),
      };
    case 'remote-tag': {
      const { remote } = ref;
      return {
        label: strings.refMenu.delete,
        disabled:
          remote === undefined ||
          refOps.deletingRemote.includes(
            remoteDeleteKey('remote-tag', ref.name),
          ),
        ...(remote !== undefined && {
          onClick: () =>
            refOps.askRef({
              kind: 'deleteRemoteTag',
              remote,
              name: withoutRemote(ref.name, remote),
            }),
        }),
      };
    }
    default:
      return ref.kind satisfies never;
  }
}

export function menuItemsOf(
  target: Bookmark,
  refs: readonly RefInfo[],
  head: string | undefined,
  detached: string | undefined,
  bookmarks: readonly Bookmark[],
  checkout: (target: CheckoutTarget) => void,
  toggleBookmark: (bookmark: Bookmark) => void,
  remote: BranchRemoteContext,
  refOps: RefMenuContext,
): ContextMenuItem[] {
  const option =
    target.kind === 'commit'
      ? checkoutCommit(target.name, detached)
      : checkoutRef(target, refs, head, detached);
  const foundRef = target.kind === 'commit' ? undefined : findRef(refs, target);
  const branchRef = foundRef?.kind === 'branch' ? foundRef : undefined;
  const tagRef = foundRef?.kind === 'tag' ? foundRef : undefined;
  const pullSubmenu =
    branchRef === undefined
      ? []
      : branchRemoteMenuItems('pull', branchRef.name, remote);
  const pushSubmenu =
    branchRef === undefined
      ? []
      : branchRemoteMenuItems('push', branchRef.name, remote);
  const remoteItems: ContextMenuItem[] = [
    { separator: true },
    {
      label: strings.remoteMenu.pull,
      disabled: !hasEnabled(pullSubmenu),
      submenu: pullSubmenu,
    },
    branchRef !== undefined
      ? {
          label: strings.remoteMenu.push,
          disabled: !hasEnabled(pushSubmenu),
          submenu: pushSubmenu,
        }
      : tagRef !== undefined
        ? {
            label: strings.remoteMenu.push,
            disabled:
              remote.tagRemote === undefined ||
              remote.tagsOnRemote.has(tagRef.name) ||
              remote.pushingTag.includes(tagRef.name),
            onClick: () => remote.pushTag(tagRef.name),
          }
        : {
            label: strings.remoteMenu.push,
            disabled: true,
            submenu: [],
          },
  ];
  const createCommit =
    target.kind === 'commit' ? target.name : foundRef?.commit;
  const createFrom = target.kind === 'commit' ? undefined : foundRef?.name;
  const createItem: ContextMenuItem =
    createCommit === undefined
      ? { label: strings.refMenu.create, disabled: true, submenu: [] }
      : {
          label: strings.refMenu.create,
          submenu: [
            {
              label: strings.refMenu.createBranch,
              onClick: () => refOps.openCreateBranch(createCommit, createFrom),
            },
            {
              label: strings.refMenu.createTag,
              onClick: () => refOps.openCreateTag(createCommit, createFrom),
            },
            {
              label: strings.refMenu.createWorktree,
              onClick: () =>
                refOps.openAddWorktree({
                  commit: createCommit,
                  ...(foundRef !== undefined && {
                    fromRef: foundRef.name,
                    ...(foundRef.kind !== 'remote-tag' && {
                      refKind: foundRef.kind,
                    }),
                    ...(foundRef.kind === 'remote' && {
                      remote: foundRef.remote,
                    }),
                    ...(foundRef.kind === 'branch' && {
                      branchInUse:
                        foundRef.name === head ||
                        remote.elsewhere.has(foundRef.name),
                    }),
                  }),
                }),
            },
          ],
        };
  const renameItem: ContextMenuItem =
    branchRef === undefined
      ? { label: strings.refMenu.rename, disabled: true }
      : {
          label: strings.refMenu.rename,
          onClick: () => refOps.openRenameBranch(branchRef.name),
        };
  const deleteItem = deleteItemOf(
    target,
    foundRef,
    head,
    remote.elsewhere,
    refOps,
  );
  const scope: ContextMenuItem =
    target.kind === 'commit'
      ? target.name === detached
        ? {
            label: strings.commits.head(shortHash(target.name)),
            sentence: strings.commits.headSaid(shortHash(target.name)),
            disabled: true,
          }
        : { label: shortHash(target.name), hash: true, disabled: true }
      : { label: target.name, name: true, disabled: true };
  const historyItems = historyMenuItemsOf({
    target,
    foundRef,
    head,
    headCommit: refOps.headCommit,
    inProgress: remote.inProgress,
    operating: refOps.operating,
    askRef: refOps.askRef,
  });
  return [
    scope,
    { separator: true },
    {
      label: strings.commits.checkout,
      disabled: option.disabled,
      onClick: () => checkout(option.target),
    },
    ...remoteItems,
    ...historyItems,
    { separator: true },
    createItem,
    renameItem,
    { separator: true },
    deleteItem,
    { separator: true },
    {
      label: hasRef(bookmarks, target)
        ? strings.commits.removeBookmark
        : strings.commits.addBookmark,
      onClick: () => toggleBookmark(target),
    },
  ];
}
