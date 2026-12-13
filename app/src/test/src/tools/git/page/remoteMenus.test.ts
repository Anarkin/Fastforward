import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import type { ContextMenuItem } from '../../../../../lib/page/contextMenuItem';
import {
  branchRemoteMenuItems,
  pullMenuItems,
  pushMenuItems,
  remoteUpstreamOf,
  type BranchRemoteContext,
} from '../../../../../tools/git/page/remoteMenus';
import type {
  PushAsk,
  RemoteAsk,
} from '../../../../../tools/git/page/remoteAsk';
import type {
  PullMode,
  RefInfo,
  Tracking,
} from '../../../../../tools/git/shared/protocol';

const remoteHash = 'a'.repeat(40);
const localHash = 'b'.repeat(40);

const refs: readonly RefInfo[] = [
  { kind: 'branch', name: 'main', commit: localHash },
  { kind: 'remote', name: 'origin/main', commit: remoteHash, remote: 'origin' },
];

function summarize(items: readonly ContextMenuItem[]) {
  return items.map((item) =>
    'separator' in item
      ? '-'
      : { label: item.label, disabled: item.disabled === true },
  );
}

suite('Remote menus', () => {
  test('resolves only remote-tracking refs for force-with-lease pinning', () => {
    assert.strictEqual(
      remoteUpstreamOf(refs, 'origin/main')?.commit,
      remoteHash,
    );
    assert.strictEqual(remoteUpstreamOf(refs, 'main'), undefined);
    assert.strictEqual(remoteUpstreamOf(refs, 'origin/missing'), undefined);
  });

  test('lists all four pull modes for the checked-out branch, disabling only Fast-Forward when diverged', () => {
    const picked: PullMode[] = [];
    const behind = pullMenuItems({
      tracking: { upstream: 'origin/main', ahead: 0, behind: 2 },
      checkedOut: true,
      elsewhere: false,
      inProgress: undefined,
      running: false,
      onPull: (mode) => picked.push(mode),
    });
    assert.deepStrictEqual(summarize(behind), [
      { label: strings.remoteMenu.pullFastForward, disabled: false },
      { label: strings.remoteMenu.pullMerge, disabled: false },
      { label: strings.remoteMenu.pullRebase, disabled: false },
      { label: strings.remoteMenu.pullRebaseAutostash, disabled: false },
    ]);
    for (const item of behind) {
      if (!('separator' in item) && !item.disabled) {
        item.onClick?.();
      }
    }
    assert.deepStrictEqual(picked, [
      'fast-forward',
      'merge',
      'rebase',
      'rebase-autostash',
    ]);

    const diverged = pullMenuItems({
      tracking: { upstream: 'origin/main', ahead: 1, behind: 2 },
      checkedOut: true,
      elsewhere: false,
      inProgress: undefined,
      running: false,
      onPull: () => undefined,
    });
    assert.deepStrictEqual(summarize(diverged), [
      { label: strings.remoteMenu.pullFastForward, disabled: true },
      { label: strings.remoteMenu.pullMerge, disabled: false },
      { label: strings.remoteMenu.pullRebase, disabled: false },
      { label: strings.remoteMenu.pullRebaseAutostash, disabled: false },
    ]);

    const duringMerge = pullMenuItems({
      tracking: { upstream: 'origin/main', ahead: 0, behind: 1 },
      checkedOut: true,
      elsewhere: false,
      inProgress: 'merge',
      running: false,
      onPull: () => undefined,
    });
    assert.ok(
      duringMerge.every((item) => 'separator' in item || item.disabled),
    );
  });

  test('shows all four pull modes for non-checked-out and untracked branches, disabling the unavailable ones', () => {
    const ok = pullMenuItems({
      tracking: { upstream: 'origin/side', ahead: 0, behind: 1 },
      checkedOut: false,
      elsewhere: false,
      inProgress: 'rebase',
      running: false,
      onPull: () => undefined,
    });
    assert.deepStrictEqual(summarize(ok), [
      { label: strings.remoteMenu.pullFastForward, disabled: false },
      { label: strings.remoteMenu.pullMerge, disabled: true },
      { label: strings.remoteMenu.pullRebase, disabled: true },
      { label: strings.remoteMenu.pullRebaseAutostash, disabled: true },
    ]);
    for (const [tracking, elsewhere] of [
      [{ upstream: 'origin/side', ahead: 1, behind: 1 }, false],
      [{ upstream: 'origin/side', ahead: 0, behind: 1 }, true],
      [undefined, false],
      [{ upstream: 'origin/side', gone: true as const }, false],
    ] as const) {
      const blocked = pullMenuItems({
        tracking,
        checkedOut: false,
        elsewhere,
        inProgress: undefined,
        running: false,
        onPull: () => undefined,
      });
      assert.deepStrictEqual(summarize(blocked), [
        { label: strings.remoteMenu.pullFastForward, disabled: true },
        { label: strings.remoteMenu.pullMerge, disabled: true },
        { label: strings.remoteMenu.pullRebase, disabled: true },
        { label: strings.remoteMenu.pullRebaseAutostash, disabled: true },
      ]);
    }
  });

  test('enables normal and confirmed force push modes appropriately and pins lease to the displayed upstream commit', () => {
    const pushed: (PushAsk | undefined)[] = [];
    const asked: RemoteAsk[] = [];
    const build = (
      tracking: Tracking | undefined,
      shownRefs: readonly RefInfo[] = refs,
      remotes: readonly string[] = ['origin'],
      running = false,
    ) =>
      pushMenuItems({
        branch: 'main',
        tracking,
        refs: shownRefs,
        remotes,
        running,
        onPush: (ask) => pushed.push(ask),
        onAskForce: (ask) => asked.push(ask),
      });

    const ahead = build({ upstream: 'origin/main', ahead: 2, behind: 0 });
    assert.deepStrictEqual(summarize(ahead), [
      { label: strings.remoteMenu.pushNormal, disabled: false },
      '-',
      { label: strings.remoteMenu.forcePush, disabled: false },
      { label: strings.remoteMenu.forcePushNoLease, disabled: false },
    ]);
    if (!('separator' in ahead[0])) {
      ahead[0].onClick?.();
    }
    assert.deepStrictEqual(pushed, [undefined]);

    const diverged = build({ upstream: 'origin/main', ahead: 1, behind: 3 });
    assert.deepStrictEqual(summarize(diverged), [
      { label: strings.remoteMenu.pushNormal, disabled: true },
      '-',
      { label: strings.remoteMenu.forcePush, disabled: false },
      { label: strings.remoteMenu.forcePushNoLease, disabled: false },
    ]);
    if (!('separator' in diverged[2]) && !('separator' in diverged[3])) {
      diverged[2].onClick?.();
      diverged[3].onClick?.();
    }
    assert.deepStrictEqual(asked, [
      {
        kind: 'forcePush',
        branch: 'main',
        upstream: 'origin/main',
        behind: 3,
        mode: 'force-with-lease',
        expectedCommit: remoteHash,
      },
      {
        kind: 'forcePush',
        branch: 'main',
        upstream: 'origin/main',
        behind: 3,
        mode: 'force',
      },
    ]);

    const behindOnly = build({ upstream: 'origin/main', ahead: 0, behind: 2 });
    assert.deepStrictEqual(summarize(behindOnly), [
      { label: strings.remoteMenu.pushNormal, disabled: true },
      '-',
      { label: strings.remoteMenu.forcePush, disabled: false },
      { label: strings.remoteMenu.forcePushNoLease, disabled: false },
    ]);

    const level = build({ upstream: 'origin/main', ahead: 0, behind: 0 });
    assert.deepStrictEqual(summarize(level), [
      { label: strings.remoteMenu.pushNormal, disabled: true },
      '-',
      { label: strings.remoteMenu.forcePush, disabled: true },
      { label: strings.remoteMenu.forcePushNoLease, disabled: true },
    ]);

    const missingRemoteRef = build(
      { upstream: 'origin/main', ahead: 1, behind: 1 },
      [],
    );
    assert.deepStrictEqual(summarize(missingRemoteRef), [
      { label: strings.remoteMenu.pushNormal, disabled: true },
      '-',
      { label: strings.remoteMenu.forcePush, disabled: true },
      { label: strings.remoteMenu.forcePushNoLease, disabled: false },
    ]);
  });

  test('lists Publish to <remote> for unpublished and gone branches, or No remote configured when there are none', () => {
    const pushed: (PushAsk | undefined)[] = [];
    for (const tracking of [
      undefined,
      { upstream: 'origin/topic', gone: true as const },
    ]) {
      const items = pushMenuItems({
        branch: 'topic',
        tracking,
        refs: [],
        remotes: ['origin', 'upstream'],
        running: false,
        onPush: (ask) => pushed.push(ask),
        onAskForce: () => undefined,
      });
      assert.deepStrictEqual(summarize(items), [
        { label: strings.remoteMenu.publishTo('origin'), disabled: false },
        { label: strings.remoteMenu.publishTo('upstream'), disabled: false },
        '-',
        { label: strings.remoteMenu.forcePush, disabled: true },
        { label: strings.remoteMenu.forcePushNoLease, disabled: true },
      ]);
      if (!('separator' in items[1])) {
        items[1].onClick?.();
      }
    }
    assert.deepStrictEqual(pushed, [
      { remote: 'upstream' },
      { remote: 'upstream' },
    ]);

    const none = pushMenuItems({
      branch: 'topic',
      tracking: undefined,
      refs: [],
      remotes: [],
      running: false,
      onPush: () => undefined,
      onAskForce: () => undefined,
    });
    assert.deepStrictEqual(summarize(none), [
      { label: strings.remoteMenu.noRemote, disabled: true },
      '-',
      { label: strings.remoteMenu.forcePush, disabled: true },
      { label: strings.remoteMenu.forcePushNoLease, disabled: true },
    ]);
  });

  test('disables all pull and push actions while running and routes checked-out vs other branches through branchRemoteMenuItems', () => {
    const busyPull = pullMenuItems({
      tracking: { upstream: 'origin/main', ahead: 0, behind: 2 },
      checkedOut: true,
      elsewhere: false,
      inProgress: undefined,
      running: true,
      onPull: () => undefined,
    });
    assert.ok(busyPull.every((item) => 'separator' in item || item.disabled));

    const busyPush = pushMenuItems({
      branch: 'main',
      tracking: { upstream: 'origin/main', ahead: 2, behind: 0 },
      refs,
      remotes: ['origin'],
      running: true,
      onPush: () => undefined,
      onAskForce: () => undefined,
    });
    assert.ok(busyPush.every((item) => 'separator' in item || item.disabled));

    const busyPublish = pushMenuItems({
      branch: 'topic',
      tracking: undefined,
      refs: [],
      remotes: ['origin'],
      running: true,
      onPush: () => undefined,
      onAskForce: () => undefined,
    });
    assert.ok(
      busyPublish.every((item) => 'separator' in item || item.disabled),
    );

    const calls: string[] = [];
    const branchRefs: readonly RefInfo[] = [
      {
        kind: 'branch',
        name: 'main',
        commit: localHash,
        tracking: { upstream: 'origin/main', ahead: 1, behind: 0 },
      },
      {
        kind: 'branch',
        name: 'side',
        commit: localHash,
        tracking: { upstream: 'origin/side', ahead: 0, behind: 1 },
      },
      {
        kind: 'remote',
        name: 'origin/main',
        commit: remoteHash,
        remote: 'origin',
      },
      {
        kind: 'remote',
        name: 'origin/side',
        commit: remoteHash,
        remote: 'origin',
      },
    ];
    const baseContext: BranchRemoteContext = {
      refs: branchRefs,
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
      pull: (mode) => calls.push(`pull:${mode ?? ''}`),
      pullBranch: (name, mode) =>
        calls.push(`pullBranch:${name}:${mode ?? ''}`),
      push: () => calls.push('push'),
      pushBranch: (name) => calls.push(`pushBranch:${name}`),
      pushTag: () => undefined,
      askRemote: () => undefined,
    };
    const mainPush = branchRemoteMenuItems('push', 'main', baseContext);
    assert.ok(!('separator' in mainPush[0]) && mainPush[0].disabled === false);
    mainPush[0].onClick?.();
    const sidePull = branchRemoteMenuItems('pull', 'side', baseContext);
    assert.ok(!('separator' in sidePull[0]) && sidePull[0].disabled === false);
    sidePull[0].onClick?.();
    assert.deepStrictEqual(calls, ['push', 'pullBranch:side:fast-forward']);

    const mainBusy = branchRemoteMenuItems('push', 'main', {
      ...baseContext,
      pushing: true,
    });
    assert.ok(mainBusy.every((item) => 'separator' in item || item.disabled));
    const sideBusy = branchRemoteMenuItems('pull', 'side', {
      ...baseContext,
      pullingBranch: ['side'],
    });
    assert.ok(sideBusy.every((item) => 'separator' in item || item.disabled));
  });

  test('measures a push against the branch it goes to rather than the one it tracks, as Push was off and a force push with lease was always refused for a branch tracking the main one', () => {
    const asked: RemoteAsk[] = [];
    const topicHash = 'c'.repeat(40);
    const build = (push: Tracking) =>
      pushMenuItems({
        branch: 'topic',
        tracking: { upstream: 'origin/main', ahead: 1, behind: 4 },
        push,
        refs: [
          ...refs,
          {
            kind: 'remote',
            name: 'origin/topic',
            commit: topicHash,
            remote: 'origin',
          },
        ],
        remotes: ['origin'],
        running: false,
        onPush: () => undefined,
        onAskForce: (ask) => asked.push(ask),
      });
    const ahead = build({ upstream: 'origin/topic', ahead: 1, behind: 0 });
    assert.deepStrictEqual(summarize(ahead)[0], {
      label: strings.remoteMenu.pushNormal,
      disabled: false,
    });
    const [, , lease] = build({
      upstream: 'origin/topic',
      ahead: 2,
      behind: 1,
    });
    assert.ok(!('separator' in lease));
    lease.onClick?.();
    assert.deepStrictEqual(asked, [
      {
        kind: 'forcePush',
        branch: 'topic',
        upstream: 'origin/topic',
        behind: 1,
        mode: 'force-with-lease',
        expectedCommit: topicHash,
      },
    ]);
    assert.deepStrictEqual(
      summarize(build({ upstream: 'origin/topic', gone: true })),
      [
        { label: strings.remoteMenu.pushNormal, disabled: false },
        '-',
        { label: strings.remoteMenu.forcePush, disabled: true },
        { label: strings.remoteMenu.forcePushNoLease, disabled: true },
      ],
    );
  });
});
