import { type Side } from '../shared/sides';
import { useCommander, useCommanderActions } from './store';
import { useShell } from '../../../shell/page/store';
import { MenuButton } from '../../../lib/page/menu';
import { strings } from '../../../lib/shared/strings';
import { driveMenu, driveOf } from './driveMenu';

export function DriveButton({
  side,
  trigger,
  onChosen,
}: {
  side: Side;
  trigger: React.Ref<HTMLButtonElement>;
  onChosen: () => void;
}) {
  const scrolling = useShell((state) => state.scrolling);
  const drives = useCommander((state) => state.drives);
  const current = useCommander((state) => {
    const pane = state.view.panes[side];
    return pane && driveOf(pane.folder, state.drives);
  });
  const actions = useCommanderActions();
  if (drives.length === 0) {
    return null;
  }
  return (
    <div className="drive-menu" onClickCapture={actions.listDrives}>
      <MenuButton
        scrolling={scrolling}
        title={strings.commander.chooseDrive}
        label={current ?? strings.commander.drivesFace}
        trigger={trigger}
        onChosen={onChosen}
        items={driveMenu(drives, current, (drive) =>
          actions.drive(side, drive),
        )}
      />
    </div>
  );
}
