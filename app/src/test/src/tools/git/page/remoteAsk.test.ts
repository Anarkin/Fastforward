import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { labeled, named } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import {
  remoteAskMessage,
  remoteConfirmContent,
} from '../../../../../tools/git/page/remoteAsk';
import { createGitStore } from '../../../../../tools/git/page/store';
import { emptyTabView } from '../../../../../tools/git/page/shownTab';
import type { GitToHost } from '../../../../../tools/git/shared/protocol';

const hash = 'a'.repeat(40);

suite('Remote confirmations', () => {
  test('builds confirmation copy with separate name lines for force push and plain sentences for merge/rebase controls', () => {
    const withLease = remoteConfirmContent({
      kind: 'forcePush',
      branch: 'main',
      upstream: 'origin/main',
      behind: 2,
      mode: 'force-with-lease',
      expectedCommit: hash,
    });
    assert.strictEqual(withLease.title, strings.remoteConfirm.forcePushTitle);
    assert.strictEqual(
      withLease.message,
      'Force push this branch? This will replace 2 commits on the remote if nothing new was pushed there.',
    );
    assert.deepStrictEqual(withLease.lines, [
      labeled('Branch', named('main')),
      labeled('Remote', named('origin/main')),
    ]);

    const withLeaseZero = remoteConfirmContent({
      kind: 'forcePush',
      branch: 'main',
      upstream: 'origin/main',
      behind: 0,
      mode: 'force-with-lease',
      expectedCommit: hash,
    });
    assert.strictEqual(
      withLeaseZero.message,
      'Force push this branch? This will overwrite the remote branch if nothing new was pushed there.',
    );

    const noLease = remoteConfirmContent({
      kind: 'forcePush',
      branch: 'feat',
      upstream: 'origin/feat',
      behind: 1,
      mode: 'force',
    });
    assert.strictEqual(
      noLease.title,
      strings.remoteConfirm.forcePushNoLeaseTitle,
    );
    assert.strictEqual(
      noLease.message,
      'Force push this branch without checking for new remote commits? This will replace 1 commit and any unfetched work on the remote.',
    );
    assert.deepStrictEqual(noLease.lines, [
      labeled('Branch', named('feat')),
      labeled('Remote', named('origin/feat')),
    ]);

    assert.strictEqual(
      remoteConfirmContent({ kind: 'abortMerge' }).title,
      strings.remoteConfirm.abortMergeTitle,
    );
    assert.strictEqual(
      remoteConfirmContent({ kind: 'skipRebase' }).title,
      strings.remoteConfirm.skipRebaseTitle,
    );
    assert.strictEqual(
      remoteConfirmContent({ kind: 'abortRebase' }).title,
      strings.remoteConfirm.abortRebaseTitle,
    );
    assert.strictEqual(
      remoteConfirmContent({ kind: 'skipCherryPick' }).title,
      strings.remoteConfirm.skipCherryPickTitle,
    );
    assert.strictEqual(
      remoteConfirmContent({ kind: 'abortCherryPick' }).title,
      strings.remoteConfirm.abortCherryPickTitle,
    );
    assert.strictEqual(
      remoteConfirmContent({ kind: 'skipRevert' }).title,
      strings.remoteConfirm.skipRevertTitle,
    );
    assert.strictEqual(
      remoteConfirmContent({ kind: 'abortRevert' }).title,
      strings.remoteConfirm.abortRevertTitle,
    );
  });

  test('always names the confirmed branch on force push messages and routes operation steps accurately', () => {
    const ask = {
      kind: 'forcePush' as const,
      branch: 'main',
      upstream: 'origin/main',
      behind: 1,
      mode: 'force-with-lease' as const,
      expectedCommit: hash,
    };
    assert.deepStrictEqual(remoteAskMessage(ask), {
      type: 'pushBranch',
      name: 'main',
      mode: 'force-with-lease',
      expectedCommit: hash,
    });
    assert.deepStrictEqual(remoteAskMessage({ kind: 'abortMerge' }), {
      type: 'finishOperation',
      kind: 'merge',
      step: 'abort',
    });
    assert.deepStrictEqual(remoteAskMessage({ kind: 'skipRebase' }), {
      type: 'finishOperation',
      kind: 'rebase',
      step: 'skip',
    });
    assert.deepStrictEqual(remoteAskMessage({ kind: 'abortRebase' }), {
      type: 'finishOperation',
      kind: 'rebase',
      step: 'abort',
    });
    assert.deepStrictEqual(remoteAskMessage({ kind: 'skipCherryPick' }), {
      type: 'finishOperation',
      kind: 'cherry-pick',
      step: 'skip',
    });
    assert.deepStrictEqual(remoteAskMessage({ kind: 'abortCherryPick' }), {
      type: 'finishOperation',
      kind: 'cherry-pick',
      step: 'abort',
    });
    assert.deepStrictEqual(remoteAskMessage({ kind: 'skipRevert' }), {
      type: 'finishOperation',
      kind: 'revert',
      step: 'skip',
    });
    assert.deepStrictEqual(remoteAskMessage({ kind: 'abortRevert' }), {
      type: 'finishOperation',
      kind: 'revert',
      step: 'abort',
    });
  });

  test('posts on confirm, clears on cancel, and clears pending confirmation on worktree switch', () => {
    const posted: GitToHost[] = [];
    const store = createGitStore((message) => posted.push(message), {
      tab: {
        ...emptyTabView,
        root: '/repo',
        repository: { head: 'main', headCommit: hash, refs: [], stashes: [] },
      },
    });
    store.getState().askRemote({
      kind: 'forcePush',
      branch: 'main',
      upstream: 'origin/main',
      behind: 1,
      mode: 'force-with-lease',
      expectedCommit: hash,
    });
    assert.ok(store.getState().remoteAsked !== undefined);
    store.getState().answerRemote(false);
    assert.strictEqual(store.getState().remoteAsked, undefined);
    assert.deepStrictEqual(posted, []);

    store.getState().askRemote({ kind: 'abortRebase' });
    store.getState().answerRemote(true);
    assert.strictEqual(store.getState().remoteAsked, undefined);
    assert.deepStrictEqual(posted, [
      { type: 'finishOperation', kind: 'rebase', step: 'abort', root: '/repo' },
    ]);

    store.getState().askRemote({ kind: 'abortMerge' });
    store.getState().receive({
      type: 'worktrees',
      worktree: '/other',
      worktrees: [],
    });
    assert.strictEqual(store.getState().remoteAsked, undefined);
  });
});
