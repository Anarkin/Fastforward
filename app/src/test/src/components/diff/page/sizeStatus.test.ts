import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { diffStatus } from '../../../../../components/diff/page/sizeStatus';

const sizes = (said: string) => ({
  said,
  hint: 'Size in bytes, before and after',
});

const lines = (said: string) => ({ said, hint: 'Lines added and removed' });

suite('Diff status', () => {
  test('tells the size of the file compared from and to, then the lines added and removed, and either alone while the other is unknown', () => {
    assert.deepStrictEqual(diffStatus({ old: 1234, new: 1300 }, '+3 −1'), [
      sizes('1,234 → 1,300'),
      lines('+3 −1'),
    ]);
    assert.deepStrictEqual(diffStatus({ old: 1, new: 1 }, undefined), [
      sizes('1 → 1'),
    ]);
    assert.deepStrictEqual(diffStatus(undefined, '+1 −0'), [lines('+1 −0')]);
    assert.strictEqual(diffStatus(undefined, undefined), undefined);
  });
});
