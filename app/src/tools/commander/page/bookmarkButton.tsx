import { type Side } from '../shared/sides';
import { useCommander, useCommanderActions } from './store';
import { useShell } from '../../../shell/page/store';
import { MenuButton } from '../../../lib/page/menu';
import { strings } from '../../../lib/shared/strings';
import { bookmarkMenu, bookmarkOf } from './bookmarks';

export function BookmarkButton({
  side,
  trigger,
  onChosen,
}: {
  side: Side;
  trigger: React.Ref<HTMLButtonElement>;
  onChosen: () => void;
}) {
  const bookmarks = useCommander((state) => state.view.bookmarks);
  const bookmark = useCommander((state) =>
    bookmarkOf(
      state.view.bookmarks,
      state.view.panes[side]?.folder,
      state.view.platform,
    ),
  );
  const canAdd = useCommander(
    (state) =>
      state.view.panes[side] !== undefined &&
      state.view.panes[side]?.archive === undefined,
  );
  const { addBookmark, removeBookmark, goToBookmark } = useCommanderActions();
  const scrolling = useShell((state) => state.scrolling);
  return (
    <MenuButton
      scrolling={scrolling}
      title={strings.commander.goToBookmark}
      label={strings.common.goToFace}
      trigger={trigger}
      onChosen={onChosen}
      items={bookmarkMenu({
        bookmarks,
        bookmark,
        canAdd,
        onAdd: () => addBookmark(side),
        onRemove: removeBookmark,
        onGo: (folder) => goToBookmark(side, folder),
      })}
    />
  );
}
