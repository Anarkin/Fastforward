import { Words } from '../../../lib/page/name';
import { renamedPath } from '../../../lib/page/fileStatus';
import { PathTitle } from '../../../lib/page/pathTitle';
import { tip } from '../../../lib/page/tips';
import type { Sentence } from '../../../lib/shared/sentences';

export function ComparedPath({
  old,
  changed,
  notes,
}: {
  old: string;
  changed: string;
  notes: readonly Sentence[];
}) {
  const renamed =
    old === changed ? undefined : renamedPath(old, changed, undefined);
  return (
    <div className="path-row compared-path">
      {renamed === undefined ? (
        <PathTitle path={changed} file />
      ) : (
        <span
          className="column-name path-title"
          {...tip(renamed, { cut: true })}
        >
          <span className="path-name">
            <Words boxed={false}>{renamed}</Words>
          </span>
        </span>
      )}
      {notes.map((note, at) => (
        <span key={at} className="compared-note">
          {typeof note === 'string' ? note : <Words>{note}</Words>}
        </span>
      ))}
    </div>
  );
}
