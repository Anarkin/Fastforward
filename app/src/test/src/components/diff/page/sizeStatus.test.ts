import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { bullet } from '../../../../../lib/page/chipTexts';
import { diffStatus } from '../../../../../components/diff/page/sizeStatus';

const sizes = (said: string) => ({
  said,
  hint: 'Size in bytes, before and after',
});

const lines = (said: string) => ({ said, hint: 'Lines added and removed' });

suite('Diff status', () => {
  test('tells the size of the file compared from and to, then the lines added and removed, and either alone while the other is unknown', () => {
    assert.deepStrictEqual(diffStatus({ old: 1234, new: 1300 }, '+3 −1'), [
      bullet,
      sizes('1,234 → 1,300'),
      bullet,
      lines('+3 −1'),
    ]);
    assert.deepStrictEqual(diffStatus({ old: 1, new: 1 }, undefined), [
      bullet,
      sizes('1 → 1'),
    ]);
    assert.deepStrictEqual(diffStatus(undefined, '+1 −0'), [
      bullet,
      lines('+1 −0'),
    ]);
    assert.strictEqual(diffStatus(undefined, undefined), undefined);
  });
});
