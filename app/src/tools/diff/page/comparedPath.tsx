import { Words } from '../../../lib/page/name';
import { renamedPath } from '../../../lib/page/fileStatus';
import { PathTitle } from '../../../lib/page/pathTitle';

export function ComparedPath({
  old,
  changed,
  notes,
}: {
  old: string;
  changed: string;
  notes: readonly string[];
}) {
  return (
    <div className="path-row compared-path">
      {old === changed ? (
        <PathTitle path={changed} file />
      ) : (
        <span className="path-title">
          <Words boxed={false}>{renamedPath(old, changed, undefined)}</Words>
        </span>
      )}
      {notes.map((note) => (
        <span key={note} className="compared-note">
          {note}
        </span>
      ))}
    </div>
  );
}
