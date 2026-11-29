import { ForwardIcon } from '../../../lib/page/icons';
import { Chips } from '../../../lib/page/chips';
import { bullet } from '../../../lib/page/chipTexts';
import { VersionButton } from '../../../components/versions/page/versionButton';
import { useShell } from '../../../shell/page/store';
import type { ComparedSide } from '../shared/protocol';
import { useDiff, useDiffActions } from './store';

function SideVersion({ side }: { readonly side: ComparedSide }) {
  const listed = useDiff((state) => state.versions[side]);
  const version = useDiff((state) =>
    side === 'old' ? state.compare?.oldVersion : state.compare?.newVersion,
  );
  const { chooseVersion } = useDiffActions();
  const scrolling = useShell((state) => state.scrolling);
  const dateFormat = useShell((state) => state.dateFormat);
  return (
    <div className={`compare-version ${side}`}>
      <VersionButton
        listed={listed}
        version={version}
        choose={(rev) => chooseVersion(side, rev)}
        dateFormat={dateFormat}
        scrolling={scrolling}
      />
    </div>
  );
}

export function CompareVersions() {
  const sideBySide = useDiff((state) => state.diffLayout === 'sideBySide');
  return (
    <div
      className={
        sideBySide ? 'compare-versions side-by-side' : 'compare-versions'
      }
    >
      {!sideBySide && <Chips chips={[bullet]} />}
      <SideVersion side="old" />
      {!sideBySide && (
        <span className="compare-arrow">
          <ForwardIcon />
        </span>
      )}
      <SideVersion side="new" />
    </div>
  );
}
