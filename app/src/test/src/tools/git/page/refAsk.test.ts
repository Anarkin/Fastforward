import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { named } from '../../../../../lib/shared/sentences';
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

  test('maps merge, rebase, cherry-pick, revert, and reset confirmations to dialog content and host messages', () => {
    const hash = 'b'.repeat(40);
    const current = named('main');

    const squash = refConfirmContent({
      kind: 'merge',
      target: { kind: 'branch', name: 'feature' },
      mode: 'squash',
      current,
    });
    assert.strictEqual(squash.title, strings.historyConfirm.mergeSquashTitle);
    assert.strictEqual(
      squash.confirm,
      strings.historyConfirm.mergeSquashConfirm,
    );
    assert.strictEqual(squash.lines.length, 2);
    assert.deepStrictEqual(
      refAskMessage({
        kind: 'merge',
        target: { kind: 'branch', name: 'feature' },
        mode: 'squash',
        current,
      }),
      {
        type: 'merge',
        target: { kind: 'branch', name: 'feature' },
        mode: 'squash',
      },
    );

    const rebase = refConfirmContent({
      kind: 'rebase',
      target: { kind: 'remote', name: 'origin/main' },
      mode: 'autostash',
      current,
    });
    assert.strictEqual(
      rebase.title,
      strings.historyConfirm.rebaseAutostashTitle,
    );
    assert.deepStrictEqual(
      refAskMessage({
        kind: 'rebase',
        target: { kind: 'remote', name: 'origin/main' },
        mode: 'autostash',
        current,
      }),
      {
        type: 'rebase',
        target: { kind: 'remote', name: 'origin/main' },
        mode: 'autostash',
      },
    );

    const pick = refConfirmContent({
      kind: 'cherryPick',
      commit: hash,
      current,
    });
    assert.strictEqual(pick.title, strings.historyConfirm.cherryPickTitle);
    assert.deepStrictEqual(
      refAskMessage({ kind: 'cherryPick', commit: hash, current }),
      { type: 'cherryPick', commit: hash },
    );

    const revert = refConfirmContent({ kind: 'revert', commit: hash, current });
    assert.strictEqual(revert.title, strings.historyConfirm.revertTitle);
    assert.deepStrictEqual(
      refAskMessage({ kind: 'revert', commit: hash, current }),
      { type: 'revert', commit: hash },
    );

    const resetHard = refConfirmContent({
      kind: 'reset',
      commit: hash,
      mode: 'hard',
      current,
    });
    assert.strictEqual(resetHard.title, strings.historyConfirm.resetHardTitle);
    assert.strictEqual(
      resetHard.confirm,
      strings.historyConfirm.resetHardConfirm,
    );
    assert.deepStrictEqual(
      refAskMessage({ kind: 'reset', commit: hash, mode: 'hard', current }),
      { type: 'reset', commit: hash, mode: 'hard' },
    );

    const removeWt = refConfirmContent({
      kind: 'removeWorktree',
      targetRoot: '/code/repo-feat',
      name: 'feat',
      missing: false,
    });
    assert.strictEqual(removeWt.title, strings.worktree.removeTitle);
    assert.strictEqual(removeWt.message, strings.worktree.removeMessage);
    assert.strictEqual(removeWt.confirm, strings.worktree.removeConfirm);
    assert.deepStrictEqual(
      refAskMessage({
        kind: 'removeWorktree',
        targetRoot: '/code/repo-feat',
        name: 'feat',
        missing: false,
      }),
      { type: 'removeWorktree', targetRoot: '/code/repo-feat' },
    );

    const removeMissing = refConfirmContent({
      kind: 'removeWorktree',
      targetRoot: '/code/repo-gone',
      name: 'gone',
      missing: true,
    });
    assert.strictEqual(
      removeMissing.message,
      strings.worktree.removeMissingMessage,
    );

    const forceRemoveWt = refConfirmContent({
      kind: 'forceRemoveWorktree',
      targetRoot: '/code/repo-feat',
      name: 'feat',
    });
    assert.strictEqual(forceRemoveWt.title, strings.worktree.forceRemoveTitle);
    assert.strictEqual(
      forceRemoveWt.confirm,
      strings.worktree.forceRemoveConfirm,
    );
    assert.deepStrictEqual(
      refAskMessage({
        kind: 'forceRemoveWorktree',
        targetRoot: '/code/repo-feat',
        name: 'feat',
      }),
      { type: 'removeWorktree', targetRoot: '/code/repo-feat', force: true },
    );
  });
});
