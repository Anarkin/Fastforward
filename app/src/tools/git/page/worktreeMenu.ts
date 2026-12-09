import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import { strings } from '../../../lib/shared/strings';
import type { WorktreeInfo } from '../shared/protocol';

export interface WorktreeMenuOptions {
  readonly operating: boolean;
  readonly askRemove: (worktree: WorktreeInfo) => void;
}

export function worktreeMenuItems(
  worktree: WorktreeInfo,
  pathItems: readonly ContextMenuItem[],
  { operating, askRemove }: WorktreeMenuOptions,
): ContextMenuItem[] {
  const pathSubmenu: ContextMenuItem =
    worktree.missing || pathItems.length === 0
      ? { label: strings.files.pathMenu, disabled: true, submenu: [] }
      : { label: strings.files.pathMenu, submenu: pathItems };
  return [
    { label: worktree.name, name: true, disabled: true },
    { separator: true },
    {
      label: strings.worktreeMenu.remove,
      disabled: worktree.main || operating,
      onClick: () => askRemove(worktree),
    },
    { separator: true },
    pathSubmenu,
  ];
}
