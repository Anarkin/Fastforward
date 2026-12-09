import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import { menuItemsOf } from './commitMenuItems';
import { refMenuContextOf, stashMenuContextOf } from './refSlice';
import { remoteContextOf } from './remoteMenus';
import { detachedHead } from './selectors';
import { stashMenuItemsOf } from './stashMenuItems';
import type { GitState, MenuTarget } from './state';

export function contextMenuItemsOf(
  state: GitState,
  target: MenuTarget,
): ContextMenuItem[] {
  const { repository } = state.tab;
  if (target.kind === 'stash') {
    return stashMenuItemsOf(
      target.commit,
      repository?.stashes ?? [],
      repository?.inProgress,
      state.tab.operating,
      stashMenuContextOf(state),
    );
  }
  return menuItemsOf(
    target,
    repository?.refs ?? [],
    repository?.head,
    detachedHead(state),
    state.bookmarks,
    state.checkout,
    state.toggleBookmark,
    remoteContextOf(state),
    refMenuContextOf(state),
  );
}
