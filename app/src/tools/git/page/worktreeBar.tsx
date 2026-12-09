import { useEffect, useMemo, useState } from 'react';
import { namedFolder } from '../../../lib/shared/sentences';
import { tip } from '../../../lib/page/tips';
import { useShellActions } from '../../../shell/page/store';
import { gitKeymap } from './keymap';
import { strings } from '../../../lib/shared/strings';
import { useBinding } from '../../../lib/page/shortcuts';
import { useGit, useGitActions } from './store';
import { Cycle } from '../../../lib/page/tabCycle';
import { preloadDelay, resting } from '../../../lib/page/resting';
import { worktreeMenuItems } from './worktreeMenu';
import { adjacentWorktree } from './worktreeSteps';

export function WorktreeBar() {
  const worktrees = useGit((state) => state.worktrees);
  const active = useGit((state) => state.tab.root);
  const operating = useGit((state) => state.tab.operating);
  const {
    selectWorktree: onSelect,
    preloadWorktree: onPreload,
    askRef,
  } = useGitActions();
  const { openPathMenu, showMenu } = useShellActions();
  const rest = useMemo(() => resting(preloadDelay), []);
  useEffect(() => rest.cancel, [rest]);

  const [cycle] = useState(() => new Cycle());
  useEffect(() => cycle.seen(active), [cycle, active]);
  useBinding(gitKeymap.worktree, (step) => {
    const root = cycle.next(active, (from) =>
      adjacentWorktree(worktrees ?? [], from, step),
    );
    if (root !== undefined) {
      onSelect(root);
    }
  });

  if (worktrees === undefined || worktrees.length < 2) {
    return null;
  }

  return (
    <nav className="worktrees">
      <div
        className="tab-list"
        role="tablist"
        aria-label={strings.tabs.worktrees}
      >
        {worktrees.map((worktree) => (
          <div
            key={worktree.root}
            role="tab"
            aria-selected={worktree.root === active}
            aria-disabled={worktree.missing || undefined}
            className={`tab ${worktree.root === active ? 'active' : ''} ${worktree.missing ? 'missing' : ''}`}
            {...tip(
              worktree.missing
                ? strings.common.folderGone(worktree.root)
                : worktree.locked === true
                  ? strings.worktree.lockedTip(
                      worktree.root,
                      worktree.lockReason,
                    )
                  : [namedFolder(worktree.root)],
            )}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const options = {
                operating,
                askRemove: (chosen: typeof worktree) =>
                  askRef({
                    kind: 'removeWorktree',
                    targetRoot: chosen.root,
                    name: chosen.name,
                    missing: chosen.missing,
                  }),
              };
              const at = { x: event.clientX, y: event.clientY };
              if (worktree.missing) {
                showMenu({
                  x: at.x,
                  y: at.y,
                  items: worktreeMenuItems(worktree, [], options),
                });
                return;
              }
              openPathMenu({
                path: worktree.root,
                file: false,
                at,
                within: (pathItems) =>
                  worktreeMenuItems(worktree, pathItems, options),
              });
            }}
            onClick={
              worktree.missing
                ? undefined
                : () => {
                    rest.cancel();
                    onSelect(worktree.root);
                  }
            }
            onPointerEnter={() =>
              !worktree.missing &&
              worktree.root !== active &&
              rest.start(() => onPreload(worktree.root))
            }
            onPointerLeave={rest.cancel}
          >
            <span className="tab-name">{worktree.name}</span>
            {!worktree.main && worktree.folder !== worktree.name && (
              <span className="tab-folder">{worktree.folder}</span>
            )}
          </div>
        ))}
      </div>
    </nav>
  );
}
