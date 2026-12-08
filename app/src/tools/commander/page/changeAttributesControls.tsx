import { strings } from '../../../lib/shared/strings';
import { nextFlagAction } from '../shared/changeFiles';
import type { FlagAction, FlagChanges } from '../shared/mediaTypes';
import { useCommander, useCommanderActions } from './store';

type FlagKey = keyof FlagChanges;

const windowsFlags: readonly FlagKey[] = [
  'readOnly',
  'hidden',
  'system',
  'archive',
];

const unixFlags: readonly FlagKey[] = ['readOnly', 'executable'];

function glyphOf(action: FlagAction): string {
  if (action === 'set') {
    return strings.symbols.checked;
  }
  if (action === 'clear') {
    return strings.symbols.cross;
  }
  return strings.symbols.dash;
}

export function ChangeAttributesControls({
  disabled,
}: {
  readonly disabled: boolean;
}) {
  const tab = useCommander((state) => state.view.tab);
  const platform = useCommander((state) => state.view.platform);
  const attributes = useCommander((state) =>
    tab === undefined ? undefined : state.changeFiles.get(tab)?.attributes,
  );
  const { updateChangeAttributes } = useCommanderActions();

  if (attributes === undefined) {
    return null;
  }

  const { commander } = strings;
  const shown = platform === 'win32' ? windowsFlags : unixFlags;

  return (
    <div className="change-fields">
      <span>{commander.changeFlagsLabel}</span>
      <div className="change-options-line">
        {shown.map((flag) => {
          const action = attributes[flag];
          return (
            <button
              key={flag}
              type="button"
              className={`confirm-button change-flag-button change-flag-${action}`}
              disabled={disabled}
              onClick={() =>
                updateChangeAttributes({ [flag]: nextFlagAction(action) })
              }
            >
              <span className="change-flag-glyph" aria-hidden="true">
                {glyphOf(action)}
              </span>
              <span>{commander.changeFlagNames[flag]}</span>
            </button>
          );
        })}
        <span className="change-hint">{commander.changeFlagLegend}</span>
      </div>
    </div>
  );
}
