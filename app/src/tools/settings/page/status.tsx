import { ColumnStatus } from '../../../lib/page/columnStatusLine';
import { strings } from '../../../lib/shared/strings';
import { isChanged } from './sections';
import { useSettings } from './store';

export function SettingsStatus() {
  const all = useSettings((state) => state.listed?.settings.length);
  const changed = useSettings(
    (state) => state.listed?.settings.filter(isChanged).length ?? 0,
  );
  return (
    <ColumnStatus loading={all === undefined}>
      {all === undefined
        ? undefined
        : [strings.settingsTool.changedCount(changed, all)]}
    </ColumnStatus>
  );
}
