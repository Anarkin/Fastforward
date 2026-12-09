import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { ContextMenuItem } from '../../../../../lib/page/contextMenuItem';
import { strings } from '../../../../../lib/shared/strings';
import { menuItemsOf } from '../../../../../tools/git/page/commitMenuItems';
import type { RefAsk } from '../../../../../tools/git/page/refAsk';
import type { RefMenuContext } from '../../../../../tools/git/page/refSlice';
import type { BranchRemoteContext } from '../../../../../tools/git/page/remoteMenus';
import type { RefInfo } from '../../../../../tools/git/shared/protocol';
import { remoteDeleteKey } from '../../../../../tools/git/shared/refNames';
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

function refContext(overrides: Partial<RefMenuContext> = {}): RefMenuContext {
  return {
    deletingRemote: [],
    headCommit: hash,
    operating: false,
    openCreateBranch: noop,
    openCreateTag: noop,
    openAddWorktree: noop,
    openRenameBranch: noop,
    askRef: noop,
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

function refStates(items: readonly ContextMenuItem[]) {
  const create = items[13];
  const rename = items[14];
  const separatorBeforeDelete = items[15];
  const remove = items[16];
  assert.ok(create !== undefined && !('separator' in create));
  assert.ok(rename !== undefined && !('separator' in rename));
  assert.ok(
    separatorBeforeDelete !== undefined && 'separator' in separatorBeforeDelete,
  );
  assert.ok(remove !== undefined && !('separator' in remove));
  assert.strictEqual(create.label, strings.refMenu.create);
  assert.strictEqual(rename.label, strings.refMenu.rename);
  assert.strictEqual(remove.label, strings.refMenu.delete);
  return {
    create,
    rename,
    remove,
    createDisabled: create.disabled === true,
    renameDisabled: rename.disabled === true,
    deleteDisabled: remove.disabled === true,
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
          refContext(),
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
          refContext(),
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
          refContext(),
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
          refContext(),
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
          refContext(),
        ),
      ),
      { pullDisabled: true, pushDisabled: true },
    );
  });

  test('enables Create, Rename, and Delete according to target kind, checkout state, and remote delete progress', () => {
    const refs: readonly RefInfo[] = [
      { kind: 'branch', name: 'main', commit: hash },
      { kind: 'branch', name: 'topic', commit: remoteHash },
      { kind: 'branch', name: 'work', commit: remoteHash },
      {
        kind: 'remote',
        name: 'team/fork/feature',
        commit: remoteHash,
        remote: 'team/fork',
      },
      { kind: 'remote', name: 'stale/orphan', commit: remoteHash },
      { kind: 'tag', name: 'v1.0', commit: hash },
      {
        kind: 'remote-tag',
        name: 'team/fork/v1.0',
        commit: hash,
        remote: 'team/fork',
      },
    ];
    const events: unknown[] = [];
    const ops = refContext({
      openCreateBranch: (commit, fromRef) =>
        events.push(['createBranch', commit, fromRef]),
      openCreateTag: (commit, fromRef) =>
        events.push(['createTag', commit, fromRef]),
      openAddWorktree: (source) => events.push(['addWorktree', source]),
      openRenameBranch: (name) => events.push(['renameBranch', name]),
      askRef: (ask: RefAsk) => events.push(['askRef', ask]),
    });
    const remote = remoteContext(refs, { elsewhere: new Set(['work']) });

    const onHeadBranch = refStates(
      menuItemsOf(
        { kind: 'branch', name: 'main' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        ops,
      ),
    );
    assert.strictEqual(onHeadBranch.createDisabled, false);
    assert.strictEqual(onHeadBranch.renameDisabled, false);
    assert.strictEqual(onHeadBranch.deleteDisabled, true);
    assert.ok(
      onHeadBranch.create.submenu !== undefined &&
        !('separator' in onHeadBranch.create.submenu[2]),
    );
    onHeadBranch.create.submenu[2].onClick?.();

    const onTopic = refStates(
      menuItemsOf(
        { kind: 'branch', name: 'topic' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        ops,
      ),
    );
    assert.strictEqual(onTopic.createDisabled, false);
    assert.strictEqual(onTopic.renameDisabled, false);
    assert.strictEqual(onTopic.deleteDisabled, false);
    assert.ok(
      onTopic.create.submenu !== undefined &&
        !('separator' in onTopic.create.submenu[0]) &&
        !('separator' in onTopic.create.submenu[1]) &&
        !('separator' in onTopic.create.submenu[2]),
    );
    onTopic.create.submenu[0].onClick?.();
    onTopic.create.submenu[1].onClick?.();
    onTopic.create.submenu[2].onClick?.();
    onTopic.rename.onClick?.();
    onTopic.remove.onClick?.();

    const onWorktreeBranch = refStates(
      menuItemsOf(
        { kind: 'branch', name: 'work' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        ops,
      ),
    );
    assert.strictEqual(onWorktreeBranch.renameDisabled, false);
    assert.strictEqual(onWorktreeBranch.deleteDisabled, true);
    assert.ok(
      onWorktreeBranch.create.submenu !== undefined &&
        !('separator' in onWorktreeBranch.create.submenu[2]),
    );
    onWorktreeBranch.create.submenu[2].onClick?.();

    const onRemote = refStates(
      menuItemsOf(
        { kind: 'remote', name: 'team/fork/feature' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        ops,
      ),
    );
    assert.strictEqual(onRemote.createDisabled, false);
    assert.ok(
      onRemote.create.submenu !== undefined &&
        !('separator' in onRemote.create.submenu[2]),
    );
    onRemote.create.submenu[2].onClick?.();
    assert.strictEqual(onRemote.renameDisabled, true);
    assert.strictEqual(onRemote.deleteDisabled, false);
    onRemote.remove.onClick?.();

    const onDeletingRemote = refStates(
      menuItemsOf(
        { kind: 'remote', name: 'team/fork/feature' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        refContext({
          deletingRemote: [remoteDeleteKey('remote', 'team/fork/feature')],
        }),
      ),
    );
    assert.strictEqual(onDeletingRemote.deleteDisabled, true);

    const onStaleRemote = refStates(
      menuItemsOf(
        { kind: 'remote', name: 'stale/orphan' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        ops,
      ),
    );
    assert.strictEqual(onStaleRemote.deleteDisabled, true);

    const onTag = refStates(
      menuItemsOf(
        { kind: 'tag', name: 'v1.0' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        ops,
      ),
    );
    assert.strictEqual(onTag.createDisabled, false);
    assert.strictEqual(onTag.renameDisabled, true);
    assert.strictEqual(onTag.deleteDisabled, false);
    assert.ok(
      onTag.create.submenu !== undefined &&
        !('separator' in onTag.create.submenu[2]),
    );
    onTag.create.submenu[2].onClick?.();
    onTag.remove.onClick?.();

    const onRemoteTag = refStates(
      menuItemsOf(
        { kind: 'remote-tag', name: 'team/fork/v1.0' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        ops,
      ),
    );
    assert.ok(
      onRemoteTag.create.submenu !== undefined &&
        !('separator' in onRemoteTag.create.submenu[2]),
    );
    onRemoteTag.create.submenu[2].onClick?.();
    assert.strictEqual(onRemoteTag.createDisabled, false);
    assert.strictEqual(onRemoteTag.renameDisabled, true);
    assert.strictEqual(onRemoteTag.deleteDisabled, false);
    onRemoteTag.remove.onClick?.();

    const onDeletingRemoteTag = refStates(
      menuItemsOf(
        { kind: 'remote-tag', name: 'team/fork/v1.0' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        refContext({
          deletingRemote: [remoteDeleteKey('remote-tag', 'team/fork/v1.0')],
        }),
      ),
    );
    assert.strictEqual(onDeletingRemoteTag.deleteDisabled, true);

    const onCommit = refStates(
      menuItemsOf(
        { kind: 'commit', name: hash },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        ops,
      ),
    );
    assert.strictEqual(onCommit.createDisabled, false);
    assert.strictEqual(onCommit.renameDisabled, true);
    assert.strictEqual(onCommit.deleteDisabled, true);
    assert.ok(
      onCommit.create.submenu !== undefined &&
        !('separator' in onCommit.create.submenu[0]) &&
        !('separator' in onCommit.create.submenu[2]),
    );
    assert.strictEqual(
      onCommit.create.submenu[2].label,
      strings.refMenu.createWorktree,
    );
    onCommit.create.submenu[0].onClick?.();
    onCommit.create.submenu[2].onClick?.();

    const onDeletedBookmark = refStates(
      menuItemsOf(
        { kind: 'branch', name: 'gone' },
        refs,
        'main',
        undefined,
        [],
        noop,
        noop,
        remote,
        ops,
      ),
    );
    assert.strictEqual(onDeletedBookmark.createDisabled, true);
    assert.deepStrictEqual(onDeletedBookmark.create.submenu, []);
    assert.strictEqual(onDeletedBookmark.renameDisabled, true);
    assert.strictEqual(onDeletedBookmark.deleteDisabled, true);

    assert.deepStrictEqual(events, [
      [
        'addWorktree',
        {
          commit: hash,
          fromRef: 'main',
          refKind: 'branch',
          branchInUse: true,
        },
      ],
      ['createBranch', remoteHash, 'topic'],
      ['createTag', remoteHash, 'topic'],
      [
        'addWorktree',
        {
          commit: remoteHash,
          fromRef: 'topic',
          refKind: 'branch',
          branchInUse: false,
        },
      ],
      ['renameBranch', 'topic'],
      ['askRef', { kind: 'deleteBranch', name: 'topic' }],
      [
        'addWorktree',
        {
          commit: remoteHash,
          fromRef: 'work',
          refKind: 'branch',
          branchInUse: true,
        },
      ],
      [
        'addWorktree',
        {
          commit: remoteHash,
          fromRef: 'team/fork/feature',
          refKind: 'remote',
          remote: 'team/fork',
        },
      ],
      [
        'askRef',
        { kind: 'deleteRemoteBranch', remote: 'team/fork', name: 'feature' },
      ],
      [
        'addWorktree',
        {
          commit: hash,
          fromRef: 'v1.0',
          refKind: 'tag',
        },
      ],
      ['askRef', { kind: 'deleteTag', name: 'v1.0' }],
      [
        'addWorktree',
        {
          commit: hash,
          fromRef: 'team/fork/v1.0',
        },
      ],
      [
        'askRef',
        { kind: 'deleteRemoteTag', remote: 'team/fork', name: 'v1.0' },
      ],
      ['createBranch', hash, undefined],
      ['addWorktree', { commit: hash }],
    ]);
  });
});
