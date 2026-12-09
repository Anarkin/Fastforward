import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import { shortHash } from '../../../lib/shared/hashes';
import { strings } from '../../../lib/shared/strings';
import type { InProgressKind, StashInfo } from '../shared/protocol';
import type { StashMenuContext } from './refSlice';

export function stashMenuItemsOf(
  commit: string,
  stashes: readonly StashInfo[],
  inProgress: InProgressKind | undefined,
  operating: boolean,
  ops: StashMenuContext,
): ContextMenuItem[] {
  const stash = stashes.find((entry) => entry.commit === commit);
  const scope: ContextMenuItem =
    stash !== undefined
      ? { label: stash.name, name: true, disabled: true }
      : { label: shortHash(commit), hash: true, disabled: true };
  const blocked = stash === undefined || inProgress !== undefined || operating;
  const dropDisabled = stash === undefined || operating;
  return [
    scope,
    { separator: true },
    {
      label: strings.stashMenu.apply,
      disabled: blocked,
      ...(stash !== undefined && {
        onClick: () => ops.applyStash(stash.name, stash.commit),
      }),
    },
    {
      label: strings.stashMenu.pop,
      disabled: blocked,
      ...(stash !== undefined && {
        onClick: () => ops.popStash(stash.name, stash.commit),
      }),
    },
    {
      label: strings.stashMenu.drop,
      disabled: dropDisabled,
      ...(stash !== undefined && {
        onClick: () =>
          ops.askRef({
            kind: 'dropStash',
            name: stash.name,
            commit: stash.commit,
            message: stash.message,
          }),
      }),
    },
    { separator: true },
    {
      label: strings.stashMenu.createBranch,
      disabled: blocked,
      ...(stash !== undefined && {
        onClick: () => ops.openStashBranch(stash.name, stash.commit),
      }),
    },
  ];
}
