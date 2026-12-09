import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import {
  emptyTabView,
  reduceTabView,
} from '../../../../../tools/git/page/shownTab';

suite('Tab view staging updates', () => {
  test('clears cached large files, syntax texts, and errors on fileSelected', () => {
    let view = reduceTabView(
      { ...emptyTabView, root: '/repo' },
      {
        type: 'showCommit',
        hash: workingTreeHash,
      },
    );
    view = reduceTabView(view, {
      type: 'diff',
      hash: workingTreeHash,
      path: 'a.ts',
      area: 'staged',
      patch: '',
    });
    view = reduceTabView(view, {
      type: 'fileDiff',
      hash: workingTreeHash,
      path: 'a.ts',
      patch:
        'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n',
      diff: view.diffs,
    });
    view = reduceTabView(view, {
      type: 'texts',
      hash: workingTreeHash,
      diff: view.diffs,
      texts: [{ path: 'a.ts', side: 'new', blob: '1', text: 'b\n' }],
    });
    view = reduceTabView(view, { type: 'error', message: 'boom' });
    assert.strictEqual(view.largeFiles.size, 1);
    assert.strictEqual(view.texts.size, 1);
    assert.strictEqual(view.error, 'boom');

    const advanced = reduceTabView(view, {
      type: 'fileSelected',
      hash: workingTreeHash,
      path: undefined,
    });
    assert.strictEqual(advanced.path, undefined);
    assert.strictEqual(advanced.area, undefined);
    assert.strictEqual(advanced.largeFiles.size, 0);
    assert.strictEqual(advanced.largeFileDiffs.size, 0);
    assert.strictEqual(advanced.texts.size, 0);
    assert.strictEqual(advanced.error, undefined);
  });
});
