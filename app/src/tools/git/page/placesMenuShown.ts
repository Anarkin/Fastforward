import { useBinding } from '../../../lib/page/shortcuts';
import { useShell, useShellActions } from '../../../shell/page/store';
import type { RefInfo, StashInfo } from '../shared/protocol';
import { gitKeymap } from './keymap';
import { placesMenu } from './placesMenu';
import { useGit, useGitActions } from './store';

const noRefs: readonly RefInfo[] = [];

const noStashes: readonly StashInfo[] = [];

export const placesTrigger = '.places-button';

export function usePlacesOpen(): boolean {
  return useShell((state) => state.menu?.menu.trigger === placesTrigger);
}

export function usePlacesToggle(): (button: Element) => void {
  const bookmarks = useGit((state) => state.bookmarks);
  const refs = useGit((state) => state.tab.repository?.refs ?? noRefs);
  const stashes = useGit((state) => state.tab.repository?.stashes ?? noStashes);
  const groups = useGit((state) => state.refIndex);
  const { jump } = useGitActions();
  const opened = usePlacesOpen();
  const { showMenu, closeMenu } = useShellActions();
  return (button) => {
    if (opened) {
      closeMenu();
      return;
    }
    const at = button.getBoundingClientRect();
    showMenu({
      x: at.left,
      y: at.top,
      items: placesMenu({ bookmarks, refs, groups, stashes }, jump),
      trigger: placesTrigger,
      filtered: true,
    });
  };
}

export function usePlacesMenu(
  list: React.RefObject<HTMLElement | null>,
  active: boolean,
): void {
  const toggle = usePlacesToggle();
  useBinding(
    gitKeymap.places,
    () => {
      const button = list.current
        ?.closest('.column')
        ?.querySelector(placesTrigger);
      if (button) {
        toggle(button);
      }
    },
    active,
  );
}
