import { shortHash } from '../../../lib/shared/hashes';
import { strings } from '../../../lib/shared/strings';
import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import type { Bookmark, CheckoutTarget, RefInfo } from '../shared/protocol';
import { hasRef } from '../shared/refNames';
import { checkoutCommit, checkoutRef } from './checkout';
import { branchRemoteMenuItems, type BranchRemoteContext } from './remoteMenus';
import type { MenuTarget } from './state';

const hasEnabled = (items: readonly ContextMenuItem[]) =>
  items.some((item) => !('separator' in item) && !item.disabled);

export function menuItemsOf(
  target: MenuTarget,
  refs: readonly RefInfo[],
  head: string | undefined,
  detached: string | undefined,
  bookmarks: readonly Bookmark[],
  checkout: (target: CheckoutTarget) => void,
  toggleBookmark: (bookmark: Bookmark) => void,
  remote: BranchRemoteContext,
): ContextMenuItem[] {
  const option =
    target.kind === 'commit'
      ? checkoutCommit(target.name, detached)
      : checkoutRef(target, refs, head, detached);
  const branchRef =
    target.kind === 'branch'
      ? refs.find((each) => each.kind === 'branch' && each.name === target.name)
      : undefined;
  const tagRef =
    target.kind === 'tag'
      ? refs.find((each) => each.kind === 'tag' && each.name === target.name)
      : undefined;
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
  return [
    scope,
    { separator: true },
    {
      label: strings.commits.checkout,
      disabled: option.disabled,
      onClick: () => checkout(option.target),
    },
    ...remoteItems,
    { separator: true },
    {
      label: hasRef(bookmarks, target)
        ? strings.commits.removeBookmark
        : strings.commits.addBookmark,
      onClick: () => toggleBookmark(target),
    },
  ];
}
