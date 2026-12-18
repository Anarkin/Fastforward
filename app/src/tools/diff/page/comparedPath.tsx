import { Words } from '../../../lib/page/name';
import { renamedPath } from '../../../lib/page/fileStatus';
import { PathTitle } from '../../../lib/page/pathTitle';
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
  return (
    <div className="path-row compared-path">
      {old === changed ? (
        <PathTitle path={changed} file />
      ) : (
        <span className="column-name path-title">
          <span className="path-name">
            <Words boxed={false}>{renamedPath(old, changed, undefined)}</Words>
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
