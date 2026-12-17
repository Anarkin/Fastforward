import { StatusDot } from '../../../lib/page/statusDot';
import { strings } from '../../../lib/shared/strings';

export function ChangedMark({ changed }: { changed: boolean }) {
  return changed ? (
    <StatusDot
      tone="warning"
      label={strings.settingsTool.changed}
      className="setting-mark changed"
    />
  ) : null;
}
