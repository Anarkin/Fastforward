import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';

suite('Size status', () => {
  test('tells the size of the file viewed in bytes as the commander tells it, its digits grouped and no unit', () => {
    assert.strictEqual(strings.common.fileSize(0), '0');
    assert.strictEqual(strings.common.fileSize(1), '1');
    assert.strictEqual(strings.common.fileSize(1234567), '1,234,567');
  });
});
