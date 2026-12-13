import { labelTip } from '../../../lib/page/tips';
import { strings } from '../../../lib/shared/strings';

export function ChangedMark({ changed }: { changed: boolean }) {
  return (
    <span
      className={`setting-mark${changed ? ' changed' : ''}`}
      {...(changed && {
        role: 'img',
        ...labelTip(strings.settingsTool.changed),
      })}
    />
  );
}
