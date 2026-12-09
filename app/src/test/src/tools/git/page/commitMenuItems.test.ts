import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { ContextMenuItem } from '../../../../../lib/page/contextMenuItem';
import { strings } from '../../../../../lib/shared/strings';
import { menuItemsOf } from '../../../../../tools/git/page/commitMenuItems';
import type { BranchRemoteContext } from '../../../../../tools/git/page/remoteMenus';
import type { RefInfo } from '../../../../../tools/git/shared/protocol';
import { noop } from '../../../../helpers/fixtures';

const hash = 'a'.repeat(40);
const remoteHash = 'b'.repeat(40);

function remoteContext(
  refs: readonly RefInfo[],
  overrides: Partial<BranchRemoteContext> = {},
): BranchRemoteContext {
  return {
    refs,
    head: 'main',
    remotes: ['origin'],
    elsewhere: new Set(),
    inProgress: undefined,
    pulling: false,
    pushing: false,
    pullingBranch: [],
    pushingBranch: [],
    pushingTag: [],
    tagRemote: 'origin',
    tagsOnRemote: new Set(),
    pull: noop,
    pullBranch: noop,
    push: noop,
    pushBranch: noop,
    pushTag: noop,
    askRemote: noop,
    ...overrides,
  };
}

function remoteStates(items: readonly ContextMenuItem[]) {
  const pull = items[4];
  const push = items[5];
  assert.ok(pull !== undefined && !('separator' in pull));
  assert.ok(push !== undefined && !('separator' in push));
  assert.strictEqual(pull.label, strings.remoteMenu.pull);
  assert.strictEqual(push.label, strings.remoteMenu.push);
  return {
    pullDisabled: pull.disabled === true,
    pushDisabled: push.disabled === true,
  };
}

suite('Commit menu items', () => {
  test('disables Pull or Push submenu parents whenever every item inside the submenu is disabled', () => {
    const levelRefs: readonly RefInfo[] = [
      {
        kind: 'branch',
        name: 'main',
        commit: hash,
        tracking: { upstream: 'origin/main', ahead: 0, behind: 0 },
      },
      { kind: 'remote', name: 'origin/main', commit: hash, remote: 'origin' },
    ];
    assert.deepStrictEqual(
      remoteStates(
        menuItemsOf(
          { kind: 'branch', name: 'main' },
          levelRefs,
          'main',
          undefined,
          [],
          noop,
          noop,
          remoteContext(levelRefs),
        ),
      ),
      { pullDisabled: false, pushDisabled: true },
    );

    const unpublishedRefs: readonly RefInfo[] = [
      { kind: 'branch', name: 'topic', commit: hash },
    ];
    assert.deepStrictEqual(
      remoteStates(
        menuItemsOf(
          { kind: 'branch', name: 'topic' },
          unpublishedRefs,
          'topic',
          undefined,
          [],
          noop,
          noop,
          remoteContext(unpublishedRefs, { head: 'topic' }),
        ),
      ),
      { pullDisabled: true, pushDisabled: false },
    );
    assert.deepStrictEqual(
      remoteStates(
        menuItemsOf(
          { kind: 'branch', name: 'topic' },
          unpublishedRefs,
          'topic',
          undefined,
          [],
          noop,
          noop,
          remoteContext(unpublishedRefs, { head: 'topic', remotes: [] }),
        ),
      ),
      { pullDisabled: true, pushDisabled: true },
    );

    const behindRefs: readonly RefInfo[] = [
      {
        kind: 'branch',
        name: 'main',
        commit: hash,
        tracking: { upstream: 'origin/main', ahead: 0, behind: 2 },
      },
      {
        kind: 'remote',
        name: 'origin/main',
        commit: remoteHash,
        remote: 'origin',
      },
    ];
    assert.deepStrictEqual(
      remoteStates(
        menuItemsOf(
          { kind: 'branch', name: 'main' },
          behindRefs,
          'main',
          undefined,
          [],
          noop,
          noop,
          remoteContext(behindRefs),
        ),
      ),
      { pullDisabled: false, pushDisabled: false },
    );
    assert.deepStrictEqual(
      remoteStates(
        menuItemsOf(
          { kind: 'branch', name: 'main' },
          behindRefs,
          'main',
          undefined,
          [],
          noop,
          noop,
          remoteContext(behindRefs, { inProgress: 'merge', pushing: true }),
        ),
      ),
      { pullDisabled: true, pushDisabled: true },
    );
  });
});
