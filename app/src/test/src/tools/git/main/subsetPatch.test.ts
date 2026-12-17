import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { patchPathBudget } from '../../../../../components/diff/shared/patchBudget';
import { comparisonOf } from '../../../../../lib/shared/comparisons';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import {
  commitSubset,
  pruneSelectedPaths,
  workingTreeDiffOf,
  workingTreeSubset,
} from '../../../../../tools/git/main/subsetPatch';
import { fileChange } from '../../../../helpers/gitValues';

suite('Git subset patch planning and selection pruning', () => {
  test('defers uncounted or oversized working-tree files in workingTreeSubset while keeping rename oldPath', () => {
    const files = [
      fileChange('a.ts', { oldPath: 'old-a.ts', insertions: 2, deletions: 1 }),
      fileChange('huge.ts', { uncounted: true, bytes: 20_000_000 }),
      fileChange('b.ts', { insertions: 3, deletions: 0 }),
    ];
    const subset = workingTreeSubset(files);
    assert.deepStrictEqual(subset.include, ['old-a.ts', 'a.ts', 'b.ts']);
    assert.strictEqual(subset.leftOut.length, 1);
    assert.strictEqual(subset.leftOut[0]?.path, 'huge.ts');
  });

  test('moves trailing commit files to overflow once patchPathBudget is exceeded while always keeping the first file', () => {
    const longDir = 'a'.repeat(500);
    const count = Math.ceil(patchPathBudget / longDir.length) + 3;
    const files = Array.from({ length: count }, (_, i) =>
      fileChange(`${longDir}/file-${i}.ts`),
    );
    const subset = commitSubset(files);
    assert.ok(subset.included.length > 0);
    assert.ok(subset.overflow.length > 0);
    assert.strictEqual(subset.included.length + subset.overflow.length, count);
    assert.strictEqual(
      subset.include.reduce((sum, each) => sum + each.length, 0) <=
        patchPathBudget,
      true,
    );

    const singleOversized = fileChange(
      `${'x'.repeat(patchPathBudget + 50)}.ts`,
    );
    const kept = commitSubset([singleOversized]);
    assert.deepStrictEqual(kept.included, [singleOversized]);
    assert.deepStrictEqual(kept.overflow, []);
  });

  test('prunes disappeared paths and normalizes remaining selections to multi, single, or section-wide', () => {
    const live = new Map([
      ['a.ts', fileChange('a.ts')],
      ['b.ts', fileChange('b.ts')],
      ['c.ts', fileChange('c.ts')],
    ]);
    assert.strictEqual(pruneSelectedPaths(live, undefined), undefined);
    assert.strictEqual(pruneSelectedPaths(live, ['a.ts', 'b.ts']), undefined);
    assert.deepStrictEqual(
      pruneSelectedPaths(live, ['a.ts', 'gone.ts', 'c.ts']),
      {
        path: undefined,
        paths: ['a.ts', 'c.ts'],
      },
    );
    assert.deepStrictEqual(pruneSelectedPaths(live, ['gone.ts', 'b.ts']), {
      path: 'b.ts',
      paths: undefined,
    });
    assert.deepStrictEqual(pruneSelectedPaths(live, ['gone1.ts', 'gone2.ts']), {
      path: undefined,
      paths: undefined,
    });
  });

  test('rejects self-comparisons and non-working-tree pairs in workingTreeDiffOf', () => {
    const a = 'a'.repeat(40);
    const b = 'b'.repeat(40);
    assert.deepStrictEqual(
      workingTreeDiffOf(comparisonOf(a, workingTreeHash)),
      { base: a, reverse: false },
    );
    assert.deepStrictEqual(
      workingTreeDiffOf(comparisonOf(workingTreeHash, a)),
      { base: a, reverse: true },
    );
    assert.strictEqual(
      workingTreeDiffOf(comparisonOf(workingTreeHash, workingTreeHash)),
      undefined,
    );
    assert.strictEqual(workingTreeDiffOf(comparisonOf(a, a)), undefined);
    assert.strictEqual(workingTreeDiffOf(comparisonOf(a, b)), undefined);
  });
});
