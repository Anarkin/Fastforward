import { lengthIn } from './cssLength';
import { useBinding } from '../../../lib/page/shortcuts';
import { useShellActions } from '../../../shell/page/store';
import type { RefInfo, StashInfo } from '../shared/protocol';
import { gitKeymap } from './keymap';
import { placesMenu } from './placesMenu';
import { useGit, useGitActions } from './store';

const noRefs: readonly RefInfo[] = [];

const noStashes: readonly StashInfo[] = [];

export function usePlacesMenu(
  list: React.RefObject<HTMLElement | null>,
  active: boolean,
): void {
  const bookmarks = useGit((state) => state.bookmarks);
  const refs = useGit((state) => state.tab.repository?.refs ?? noRefs);
  const stashes = useGit((state) => state.tab.repository?.stashes ?? noStashes);
  const groups = useGit((state) => state.refIndex);
  const { showMenu } = useShellActions();
  const { jump } = useGitActions();
  useBinding(
    gitKeymap.places,
    () => {
      const element = list.current?.closest('.column-body');
      if (!element) {
        return;
      }
      const body = element.getBoundingClientRect();
      const space = lengthIn(
        element,
        'calc(var(--column-line, 0px) + var(--bar-space))',
      );
      showMenu({
        x: body.left + space,
        y: body.top + space,
        items: placesMenu({ bookmarks, refs, groups, stashes }, jump),
      });
    },
    active,
  );
}
