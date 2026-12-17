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

  test('tracks multi-path selections on showFile, diff, and fileSelected while dropping late diffs for other path sets', () => {
    let view = reduceTabView(
      { ...emptyTabView, root: '/repo' },
      { type: 'showCommit', hash: workingTreeHash },
    );
    view = reduceTabView(view, {
      type: 'showFile',
      path: undefined,
      paths: ['a.ts', 'b.ts'],
      area: 'unstaged',
    });
    assert.strictEqual(view.path, undefined);
    assert.deepStrictEqual(view.paths, ['a.ts', 'b.ts']);
    assert.strictEqual(view.area, 'unstaged');

    const ignored = reduceTabView(view, {
      type: 'diff',
      hash: workingTreeHash,
      path: 'a.ts',
      area: 'unstaged',
      patch: 'stale',
    });
    assert.strictEqual(ignored, view);

    const accepted = reduceTabView(view, {
      type: 'diff',
      hash: workingTreeHash,
      path: undefined,
      paths: ['a.ts', 'b.ts'],
      area: 'unstaged',
      patch: 'combined',
    });
    assert.strictEqual(accepted.patch, 'combined');
    assert.deepStrictEqual(accepted.paths, ['a.ts', 'b.ts']);

    const narrowed = reduceTabView(accepted, {
      type: 'fileSelected',
      hash: workingTreeHash,
      path: undefined,
      paths: ['b.ts', 'c.ts'],
      area: 'unstaged',
    });
    assert.deepStrictEqual(narrowed.paths, ['b.ts', 'c.ts']);
    assert.strictEqual(narrowed.path, undefined);
  });

  test('prunes disappeared paths from multi-selection when a fresh files list arrives', () => {
    let view = reduceTabView(
      { ...emptyTabView, root: '/repo' },
      { type: 'showCommit', hash: workingTreeHash },
    );
    view = reduceTabView(view, {
      type: 'showFile',
      path: undefined,
      paths: ['a.ts', 'b.ts', 'c.ts'],
      area: 'unstaged',
    });

    const twoLeft = reduceTabView(view, {
      type: 'files',
      hash: workingTreeHash,
      files: [
        {
          path: 'a.ts',
          oldPath: undefined,
          status: 'M',
          insertions: 1,
          deletions: 0,
        },
        {
          path: 'c.ts',
          oldPath: undefined,
          status: 'M',
          insertions: 1,
          deletions: 0,
        },
      ],
      staged: [],
    });
    assert.strictEqual(twoLeft.path, undefined);
    assert.deepStrictEqual(twoLeft.paths, ['a.ts', 'c.ts']);

    const oneLeft = reduceTabView(twoLeft, {
      type: 'files',
      hash: workingTreeHash,
      files: [
        {
          path: 'c.ts',
          oldPath: undefined,
          status: 'M',
          insertions: 1,
          deletions: 0,
        },
      ],
      staged: [],
    });
    assert.strictEqual(oneLeft.path, 'c.ts');
    assert.strictEqual(oneLeft.paths, undefined);

    const noneLeft = reduceTabView(twoLeft, {
      type: 'files',
      hash: workingTreeHash,
      files: [],
      staged: [],
    });
    assert.strictEqual(noneLeft.path, undefined);
    assert.strictEqual(noneLeft.paths, undefined);
  });
});
