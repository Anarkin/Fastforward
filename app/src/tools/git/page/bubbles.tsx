import { named } from '../../../lib/shared/sentences';
import { tip } from '../../../lib/page/tips';
import { shortHash } from '../../../lib/shared/hashes';
import type { BookmarkRef, Tracking } from '../shared/protocol';
import { strings } from '../../../lib/shared/strings';
import {
  commitMenuTarget,
  refMenuTarget,
  stashMenuTarget,
  useContextMenu,
  useOpenMenu,
} from './menus';
import { useGit } from './store';
import { PullIcon, PushIcon } from '../../../lib/page/icons';
import { memo } from 'react';
import {
  isCheckedOut,
  lookKey,
  trackingCounts,
  type BubbleLook,
  type CountKey,
} from './bubbleLooks';

export function HeadBubble({ hash }: { hash: string }) {
  const menu = useContextMenu(commitMenuTarget(hash));
  return (
    <span
      className="badge head checked-out"
      {...tip(strings.commits.detachedAt(hash))}
      {...menu}
    >
      {strings.commits.head(shortHash(hash))}
    </span>
  );
}

export function CommitBubble({ hash }: { hash: string }) {
  const menu = useContextMenu(commitMenuTarget(hash));
  return (
    <span
      className="badge hash"
      {...tip(strings.commits.commit(hash))}
      {...menu}
    >
      {shortHash(hash)}
    </span>
  );
}

export function RefBubble({
  info,
  missing = false,
  counts = false,
  tracking,
}: {
  info: BookmarkRef;
  missing?: boolean;
  counts?: boolean;
  tracking?: Tracking | undefined;
}) {
  const { kind, name } = info;
  const menu = useContextMenu(refMenuTarget(info));
  const head = useGit((state) => state.tab.repository?.head);
  const checkedOut = isCheckedOut(info, head);
  const pulling = useGit((state) =>
    checkedOut ? state.tab.pulling : state.tab.pullingBranch.includes(name),
  );
  const pushing = useGit((state) =>
    checkedOut ? state.tab.pushing : state.tab.pushingBranch.includes(name),
  );
  const shown = counts ? trackingCounts(info, tracking) : [];
  const withCounts = shown.length > 0;
  return (
    <span
      className={`badge ${kind} ${checkedOut ? 'checked-out' : ''} ${missing ? 'missing' : ''} ${withCounts ? 'with-counts' : ''}`}
      {...tip(
        missing
          ? strings.commits.gone(name)
          : checkedOut
            ? strings.commits.checkedOut(name)
            : [named(name)],
        { cut: !missing && !checkedOut },
      )}
      {...menu}
    >
      {withCounts ? <span className="bubble-name">{name}</span> : name}
      {withCounts && (
        <span className="bubble-counts">
          {shown.map(({ key, count }) => (
            <span
              key={key}
              className={`bubble-stat ${key} ${(key === 'pull' ? pulling : pushing) ? 'running' : ''}`}
            >
              {countIcon(key)}
              <span className="bubble-count">{count}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

function countIcon(key: CountKey): React.ReactNode {
  return key === 'pull' ? <PullIcon /> : <PushIcon />;
}

export const BubbleReplica = memo(
  function BubbleReplica({ look }: { look: BubbleLook }) {
    const withCounts = look.counts.length > 0;
    return (
      <span className={`badge ${look.kind} ${withCounts ? 'with-counts' : ''}`}>
        {withCounts ? (
          <span className="bubble-name">{look.text}</span>
        ) : (
          look.text
        )}
        {withCounts && (
          <span className="bubble-counts">
            {look.counts.map((entry) => (
              <span key={entry.key} className={`bubble-stat ${entry.key}`}>
                {countIcon(entry.key)}
                <span className="bubble-count">{entry.count}</span>
              </span>
            ))}
          </span>
        )}
      </span>
    );
  },
  (before, after) =>
    before.look === after.look || lookKey(before.look) === lookKey(after.look),
);

export function StashBubble({ hash }: { hash?: string }) {
  const open = useOpenMenu();
  return (
    <span
      className="badge stash"
      {...(hash !== undefined && {
        onContextMenu: (event: React.MouseEvent) =>
          open(event, stashMenuTarget(hash)),
      })}
    >
      {strings.commits.stash}
    </span>
  );
}
