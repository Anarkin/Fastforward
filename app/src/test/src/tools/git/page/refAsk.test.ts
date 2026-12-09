import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import {
  refAskMessage,
  refConfirmContent,
} from '../../../../../tools/git/page/refAsk';

suite('Ref confirmation helpers', () => {
  test('maps every local and remote branch or tag delete prompt to its dialog content and host message', () => {
    const localBranch = refConfirmContent({
      kind: 'deleteBranch',
      name: 'topic',
    });
    assert.strictEqual(localBranch.title, strings.refConfirm.deleteBranchTitle);
    assert.strictEqual(localBranch.confirm, strings.refConfirm.deleteConfirm);
    assert.deepStrictEqual(
      refAskMessage({ kind: 'deleteBranch', name: 'topic' }),
      { type: 'deleteBranch', name: 'topic' },
    );

    const forceBranch = refConfirmContent({
      kind: 'forceDeleteBranch',
      name: 'topic',
    });
    assert.strictEqual(
      forceBranch.title,
      strings.refConfirm.forceDeleteBranchTitle,
    );
    assert.strictEqual(
      forceBranch.confirm,
      strings.refConfirm.forceDeleteConfirm,
    );
    assert.deepStrictEqual(
      refAskMessage({ kind: 'forceDeleteBranch', name: 'topic' }),
      { type: 'deleteBranch', name: 'topic', force: true },
    );

    const remoteBranch = refConfirmContent({
      kind: 'deleteRemoteBranch',
      remote: 'team/fork',
      name: 'feature',
    });
    assert.strictEqual(
      remoteBranch.title,
      strings.refConfirm.deleteRemoteBranchTitle,
    );
    assert.strictEqual(remoteBranch.lines.length, 2);
    assert.deepStrictEqual(
      refAskMessage({
        kind: 'deleteRemoteBranch',
        remote: 'team/fork',
        name: 'feature',
      }),
      { type: 'deleteRemoteBranch', remote: 'team/fork', name: 'feature' },
    );

    const localTag = refConfirmContent({ kind: 'deleteTag', name: 'v1.0' });
    assert.strictEqual(localTag.title, strings.refConfirm.deleteTagTitle);
    assert.deepStrictEqual(refAskMessage({ kind: 'deleteTag', name: 'v1.0' }), {
      type: 'deleteTag',
      name: 'v1.0',
    });

    const remoteTag = refConfirmContent({
      kind: 'deleteRemoteTag',
      remote: 'origin',
      name: 'v1.0',
    });
    assert.strictEqual(
      remoteTag.title,
      strings.refConfirm.deleteRemoteTagTitle,
    );
    assert.strictEqual(remoteTag.lines.length, 2);
    assert.deepStrictEqual(
      refAskMessage({
        kind: 'deleteRemoteTag',
        remote: 'origin',
        name: 'v1.0',
      }),
      { type: 'deleteRemoteTag', remote: 'origin', name: 'v1.0' },
    );
  });

  test('maps drop stash and dirty-checkout carry prompts including the Stash, Switch & Pop extra action', () => {
    const hash = 'a'.repeat(40);
    const drop = refConfirmContent({
      kind: 'dropStash',
      name: 'stash@{0}',
      commit: hash,
      message: 'WIP on main',
    });
    assert.strictEqual(drop.title, strings.stashConfirm.dropTitle);
    assert.strictEqual(drop.confirm, strings.stashConfirm.dropConfirm);
    assert.strictEqual(drop.lines.length, 2);
    assert.strictEqual(drop.extra, undefined);
    assert.deepStrictEqual(
      refAskMessage({
        kind: 'dropStash',
        name: 'stash@{0}',
        commit: hash,
        message: 'WIP on main',
      }),
      { type: 'dropStash', name: 'stash@{0}', commit: hash },
    );

    const dropBlank = refConfirmContent({
      kind: 'dropStash',
      name: 'stash@{1}',
      commit: hash,
      message: '',
    });
    assert.strictEqual(dropBlank.lines.length, 1);

    const dirtyBranch = refConfirmContent({
      kind: 'dirtyCheckout',
      target: { kind: 'branch', name: 'feature' },
    });
    assert.strictEqual(
      dirtyBranch.title,
      strings.stashConfirm.dirtyCheckoutTitle,
    );
    assert.strictEqual(
      dirtyBranch.confirm,
      strings.stashConfirm.stashAndSwitch,
    );
    assert.deepStrictEqual(dirtyBranch.extra, {
      label: strings.stashConfirm.stashSwitchAndPop,
      message: {
        type: 'carryCheckout',
        target: { kind: 'branch', name: 'feature' },
        action: 'stash-and-pop',
      },
    });
    assert.deepStrictEqual(
      refAskMessage({
        kind: 'dirtyCheckout',
        target: { kind: 'branch', name: 'feature' },
      }),
      {
        type: 'carryCheckout',
        target: { kind: 'branch', name: 'feature' },
        action: 'stash',
      },
    );

    const dirtyCommit = refConfirmContent({
      kind: 'dirtyCheckout',
      target: { kind: 'commit', hash },
    });
    assert.strictEqual(dirtyCommit.lines.length, 1);
    assert.deepStrictEqual(dirtyCommit.extra?.message, {
      type: 'carryCheckout',
      target: { kind: 'commit', hash },
      action: 'stash-and-pop',
    });
  });
});
