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
});
