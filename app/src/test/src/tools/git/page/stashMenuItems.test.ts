import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { ContextMenuItem } from '../../../../../lib/page/contextMenuItem';
import { strings } from '../../../../../lib/shared/strings';
import { contextMenuItemsOf } from '../../../../../tools/git/page/commitMenus';
import type { RefAsk } from '../../../../../tools/git/page/refAsk';
import type { StashMenuContext } from '../../../../../tools/git/page/refSlice';
import { emptyTabView } from '../../../../../tools/git/page/shownTab';
import { stashMenuItemsOf } from '../../../../../tools/git/page/stashMenuItems';
import { createGitStore } from '../../../../../tools/git/page/store';
import type {
  GitToHost,
  StashInfo,
} from '../../../../../tools/git/shared/protocol';

const hashA = 'a'.repeat(40);
const hashB = 'b'.repeat(40);

const stashes: readonly StashInfo[] = [
  { name: 'stash@{0}', commit: hashA, message: 'WIP on main: latest' },
  { name: 'stash@{1}', commit: hashB, message: 'On main: earlier' },
];

type ActionItem = Exclude<ContextMenuItem, { readonly separator: true }>;

function findItem(
  items: readonly ContextMenuItem[],
  label: string,
): ActionItem {
  const found = items.find(
    (item): item is ActionItem =>
      !('separator' in item) && item.label === label,
  );
  assert.ok(found, label);
  return found;
}

suite('Stash context menu items', () => {
  test('shows dimmed scope header, Apply, Pop, Create Branch, and Drop with dividers and invokes callbacks', () => {
    const calls: string[] = [];
    const asked: RefAsk[] = [];
    const ops: StashMenuContext = {
      applyStash: (name, commit) => calls.push(`apply:${name}:${commit}`),
      popStash: (name, commit) => calls.push(`pop:${name}:${commit}`),
      openStashBranch: (name, commit) => calls.push(`branch:${name}:${commit}`),
      askRef: (ask) => asked.push(ask),
    };

    const items = stashMenuItemsOf(hashB, stashes, undefined, false, ops);
    assert.deepStrictEqual(items[0], {
      label: 'stash@{1}',
      name: true,
      disabled: true,
    });
    assert.deepStrictEqual(items[1], { separator: true });
    assert.deepStrictEqual(items[5], { separator: true });
    assert.strictEqual(items.length, 7);

    const apply = findItem(items, strings.stashMenu.apply);
    const pop = findItem(items, strings.stashMenu.pop);
    const branch = findItem(items, strings.stashMenu.createBranch);
    const drop = findItem(items, strings.stashMenu.drop);
    assert.strictEqual(apply.disabled, false);
    assert.strictEqual(pop.disabled, false);
    assert.strictEqual(branch.disabled, false);
    assert.strictEqual(drop.disabled, false);

    apply.onClick?.();
    pop.onClick?.();
    branch.onClick?.();
    drop.onClick?.();
    assert.deepStrictEqual(calls, [
      `apply:stash@{1}:${hashB}`,
      `pop:stash@{1}:${hashB}`,
      `branch:stash@{1}:${hashB}`,
    ]);
    assert.deepStrictEqual(asked, [
      {
        kind: 'dropStash',
        name: 'stash@{1}',
        commit: hashB,
        message: 'On main: earlier',
      },
    ]);
  });

  test('disables Apply, Pop, and Create Branch during merge or rebase while keeping Drop enabled, and disables all while operating or missing', () => {
    const ops: StashMenuContext = {
      applyStash: () => undefined,
      popStash: () => undefined,
      openStashBranch: () => undefined,
      askRef: () => undefined,
    };

    const rebasing = stashMenuItemsOf(hashA, stashes, 'rebase', false, ops);
    assert.strictEqual(
      findItem(rebasing, strings.stashMenu.apply).disabled,
      true,
    );
    assert.strictEqual(
      findItem(rebasing, strings.stashMenu.pop).disabled,
      true,
    );
    assert.strictEqual(
      findItem(rebasing, strings.stashMenu.createBranch).disabled,
      true,
    );
    assert.strictEqual(
      findItem(rebasing, strings.stashMenu.drop).disabled,
      false,
    );

    const operating = stashMenuItemsOf(hashA, stashes, undefined, true, ops);
    assert.strictEqual(
      findItem(operating, strings.stashMenu.apply).disabled,
      true,
    );
    assert.strictEqual(
      findItem(operating, strings.stashMenu.drop).disabled,
      true,
    );

    const missingHash = 'c'.repeat(40);
    const missing = stashMenuItemsOf(
      missingHash,
      stashes,
      undefined,
      false,
      ops,
    );
    assert.deepStrictEqual(missing[0], {
      label: 'ccccccc',
      hash: true,
      disabled: true,
    });
    assert.strictEqual(
      findItem(missing, strings.stashMenu.apply).disabled,
      true,
    );
    assert.strictEqual(
      findItem(missing, strings.stashMenu.drop).disabled,
      true,
    );
  });

  test('dispatches stash targets from contextMenuItemsOf and posts stash messages through the store', () => {
    const posted: GitToHost[] = [];
    const store = createGitStore((message) => posted.push(message), {
      tab: {
        ...emptyTabView,
        root: '/repo',
        repository: {
          head: 'main',
          headCommit: hashA,
          refs: [{ kind: 'branch', name: 'main', commit: hashA }],
          stashes,
        },
      },
    });
    const items = contextMenuItemsOf(store.getState(), {
      kind: 'stash',
      commit: hashA,
    });
    findItem(items, strings.stashMenu.apply).onClick?.();
    findItem(items, strings.stashMenu.pop).onClick?.();
    findItem(items, strings.stashMenu.createBranch).onClick?.();
    assert.deepStrictEqual(posted, [
      { type: 'applyStash', root: '/repo', name: 'stash@{0}', commit: hashA },
      { type: 'popStash', root: '/repo', name: 'stash@{0}', commit: hashA },
    ]);
    assert.deepStrictEqual(store.getState().refModal, {
      kind: 'stashBranch',
      stashName: 'stash@{0}',
      stashCommit: hashA,
    });
  });
});
