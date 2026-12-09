import * as assert from 'node:assert';
import { isValidElement } from 'react';
import { suite, test } from 'vitest';
import type { ContextMenuItem } from '../../../../../lib/page/contextMenuItem';
import { hashed, named } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { Files } from '../../../../../tools/git/page/filesColumn';
import { historyMenuItemsOf } from '../../../../../tools/git/page/historyMenus';
import type { RefAsk } from '../../../../../tools/git/page/refAsk';
import { emptyTabView } from '../../../../../tools/git/page/shownTab';
import { createGitStore } from '../../../../../tools/git/page/store';
import {
  workingTreeHash,
  type GitToHost,
  type InProgressKind,
  type RefInfo,
} from '../../../../../tools/git/shared/protocol';
import { renderedBy } from '../../../../helpers/componentFixtures';
import { fileChange } from '../../../../helpers/gitValues';

const headHash = 'a'.repeat(40);
const otherHash = 'b'.repeat(40);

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

function actionLeaves(items: readonly ContextMenuItem[]): ActionItem[] {
  const leaves: ActionItem[] = [];
  for (const item of items) {
    if ('separator' in item) {
      continue;
    }
    if (item.submenu !== undefined) {
      leaves.push(...actionLeaves(item.submenu));
    } else {
      leaves.push(item);
    }
  }
  return leaves;
}

function toolbarButtonsOf(
  inProgress: InProgressKind,
  options: { readonly conflict?: boolean; readonly operating?: boolean } = {},
  posted: GitToHost[] = [],
) {
  const store = createGitStore((message) => posted.push(message), {
    tab: {
      ...emptyTabView,
      root: '/repo',
      hash: workingTreeHash,
      operating: options.operating ?? false,
      files:
        options.conflict === true
          ? [fileChange('a.ts', { conflict: true })]
          : [],
      repository: {
        head: 'main',
        headCommit: headHash,
        refs: [],
        stashes: [],
        inProgress,
      },
    },
  });
  const column = renderedBy(Files, {}, { git: store });
  assert.ok(
    isValidElement<{
      start?: React.ReactElement<{
        children: React.ReactElement<{
          disabled?: boolean;
          'data-tip'?: string;
          onClick: () => void;
        }>[];
      }>;
    }>(column),
  );
  return {
    store,
    buttons: column.props.start?.props.children ?? [],
  };
}

suite('History menu items and operation controls', () => {
  test('enables Merge, Rebase, Cherry-pick, Revert, and Reset on another ref with ellipsis on every confirmed action', () => {
    const asked: RefAsk[] = [];
    const featureRef: RefInfo = {
      kind: 'branch',
      name: 'feature',
      commit: otherHash,
    };
    const items = historyMenuItemsOf({
      target: { kind: 'branch', name: 'feature' },
      foundRef: featureRef,
      head: 'main',
      headCommit: headHash,
      inProgress: undefined,
      operating: false,
      askRef: (ask) => asked.push(ask),
    });

    for (const leaf of actionLeaves(items)) {
      assert.ok(
        leaf.label.endsWith('...'),
        `Expected ${leaf.label} to end with ...`,
      );
    }

    const merge = findItem(items, strings.historyMenu.merge);
    const rebase = findItem(items, strings.historyMenu.rebase);
    const cherryPick = findItem(items, strings.historyMenu.cherryPick);
    const revert = findItem(items, strings.historyMenu.revert);
    const reset = findItem(items, strings.historyMenu.reset);
    assert.strictEqual(merge.disabled, undefined);
    assert.strictEqual(rebase.disabled, undefined);
    assert.strictEqual(cherryPick.disabled, undefined);
    assert.strictEqual(revert.disabled, undefined);
    assert.strictEqual(reset.disabled, undefined);

    findItem(merge.submenu ?? [], strings.historyMenu.mergeDefault).onClick?.();
    findItem(merge.submenu ?? [], strings.historyMenu.mergeNoFf).onClick?.();
    findItem(merge.submenu ?? [], strings.historyMenu.mergeSquash).onClick?.();
    findItem(
      rebase.submenu ?? [],
      strings.historyMenu.rebaseDefault,
    ).onClick?.();
    findItem(
      rebase.submenu ?? [],
      strings.historyMenu.rebaseAutostash,
    ).onClick?.();
    cherryPick.onClick?.();
    revert.onClick?.();
    findItem(reset.submenu ?? [], strings.historyMenu.resetSoft).onClick?.();
    findItem(reset.submenu ?? [], strings.historyMenu.resetMixed).onClick?.();
    findItem(reset.submenu ?? [], strings.historyMenu.resetHard).onClick?.();

    const current = named('main');
    const target = { kind: 'branch' as const, name: 'feature' };
    assert.deepStrictEqual(asked, [
      { kind: 'merge', target, mode: 'default', current },
      { kind: 'merge', target, mode: 'no-ff', current },
      { kind: 'merge', target, mode: 'squash', current },
      { kind: 'rebase', target, mode: 'default', current },
      { kind: 'rebase', target, mode: 'autostash', current },
      { kind: 'cherryPick', commit: otherHash, current },
      { kind: 'revert', commit: otherHash, current },
      { kind: 'reset', commit: otherHash, mode: 'soft', current },
      { kind: 'reset', commit: otherHash, mode: 'mixed', current },
      { kind: 'reset', commit: otherHash, mode: 'hard', current },
    ]);
  });

  test('keeps Revert enabled on HEAD while disabling Merge, Rebase, Cherry-pick, and Reset, and formats detached HEAD as a hash', () => {
    const asked: RefAsk[] = [];
    const onHead = historyMenuItemsOf({
      target: { kind: 'commit', name: headHash },
      foundRef: undefined,
      head: undefined,
      headCommit: headHash,
      inProgress: undefined,
      operating: false,
      askRef: (ask) => asked.push(ask),
    });

    assert.strictEqual(
      findItem(onHead, strings.historyMenu.merge).disabled,
      true,
    );
    assert.strictEqual(
      findItem(onHead, strings.historyMenu.rebase).disabled,
      true,
    );
    assert.strictEqual(
      findItem(onHead, strings.historyMenu.cherryPick).disabled,
      true,
    );
    assert.strictEqual(
      findItem(onHead, strings.historyMenu.reset).disabled,
      true,
    );
    const revert = findItem(onHead, strings.historyMenu.revert);
    assert.strictEqual(revert.disabled, undefined);
    revert.onClick?.();
    assert.deepStrictEqual(asked, [
      { kind: 'revert', commit: headHash, current: hashed('aaaaaaa') },
    ]);
  });

  test('disables all history items for remote tags, unborn HEAD, active operations, and in-progress states', () => {
    const remoteTag: RefInfo = {
      kind: 'remote-tag',
      name: 'origin/v1',
      commit: otherHash,
      remote: 'origin',
    };
    const cases = [
      historyMenuItemsOf({
        target: { kind: 'remote-tag', name: 'origin/v1' },
        foundRef: remoteTag,
        head: 'main',
        headCommit: headHash,
        inProgress: undefined,
        operating: false,
        askRef: () => undefined,
      }),
      historyMenuItemsOf({
        target: { kind: 'commit', name: otherHash },
        foundRef: undefined,
        head: 'main',
        headCommit: undefined,
        inProgress: undefined,
        operating: false,
        askRef: () => undefined,
      }),
      historyMenuItemsOf({
        target: { kind: 'commit', name: otherHash },
        foundRef: undefined,
        head: 'main',
        headCommit: headHash,
        inProgress: 'cherry-pick',
        operating: false,
        askRef: () => undefined,
      }),
      historyMenuItemsOf({
        target: { kind: 'commit', name: otherHash },
        foundRef: undefined,
        head: 'main',
        headCommit: headHash,
        inProgress: undefined,
        operating: true,
        askRef: () => undefined,
      }),
    ];
    for (const items of cases) {
      for (const label of [
        strings.historyMenu.merge,
        strings.historyMenu.rebase,
        strings.historyMenu.cherryPick,
        strings.historyMenu.revert,
        strings.historyMenu.reset,
      ]) {
        assert.strictEqual(findItem(items, label).disabled, true);
      }
    }
  });

  test('shows Continue, Skip, and Abort toolbar controls during cherry-pick and revert and disables Continue while conflicted', () => {
    for (const kind of ['cherry-pick', 'revert'] as const) {
      const blocked = toolbarButtonsOf(kind, { conflict: true });
      assert.strictEqual(blocked.buttons.length, 3);
      assert.strictEqual(blocked.buttons[0]?.props.disabled, true);
      assert.strictEqual(
        blocked.buttons[0]?.props['data-tip'],
        strings.operation.continueBlocked(kind),
      );
      blocked.buttons[1]?.props.onClick();
      assert.deepStrictEqual(blocked.store.getState().remoteAsked, {
        kind: kind === 'cherry-pick' ? 'skipCherryPick' : 'skipRevert',
      });
      blocked.buttons[2]?.props.onClick();
      assert.deepStrictEqual(blocked.store.getState().remoteAsked, {
        kind: kind === 'cherry-pick' ? 'abortCherryPick' : 'abortRevert',
      });

      const posted: GitToHost[] = [];
      const ready = toolbarButtonsOf(kind, {}, posted);
      assert.strictEqual(ready.buttons[0]?.props.disabled, false);
      ready.buttons[0]?.props.onClick();
      assert.deepStrictEqual(posted, [
        { type: 'finishOperation', kind, step: 'continue', root: '/repo' },
      ]);
    }
  });
});
