import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { nextFileAfterStaging } from '../../../../../tools/git/main/stagingSelection';

suite('Selection after staging or unstaging', () => {
  test('advances to the next file in tree order, falls back to the previous file when the last is removed, and clears when none remain', () => {
    const before = ['z.ts', 'a/b/first.ts', 'a/b/second.ts', 'm/only.ts'];
    assert.strictEqual(
      nextFileAfterStaging(
        before,
        ['z.ts', 'a/b/second.ts', 'm/only.ts'],
        'a/b/first.ts',
      ),
      'a/b/second.ts',
    );
    assert.strictEqual(
      nextFileAfterStaging(
        before,
        ['a/b/first.ts', 'a/b/second.ts', 'm/only.ts'],
        'z.ts',
      ),
      'm/only.ts',
    );
    assert.strictEqual(
      nextFileAfterStaging(before, ['z.ts'], 'a/b/first.ts'),
      'z.ts',
    );
    assert.strictEqual(nextFileAfterStaging(before, [], 'z.ts'), undefined);
  });

  test('keeps the selected file when it remains in the area after partial staging', () => {
    assert.strictEqual(
      nextFileAfterStaging(['a.ts', 'b.ts'], ['a.ts', 'b.ts'], 'a.ts'),
      'a.ts',
    );
  });
});
