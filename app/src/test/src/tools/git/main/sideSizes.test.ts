import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { sideBlobs } from '../../../../../tools/git/main/sideSizes';

const zeros = '0'.repeat(40);
const a = 'a'.repeat(40);
const b = 'b'.repeat(40);

const patch = (index: string) =>
  [
    'diff --git a/x.ts b/x.ts',
    index,
    '--- a/x.ts',
    '+++ b/x.ts',
    '@@ -1 +1 @@',
    '-1',
    '+2',
  ].join('\n');

suite('Side sizes', () => {
  test('takes the blobs of the two sides of the file from the index line of its patch, a side the file is missing from as none, and nothing from a patch without one', () => {
    assert.deepStrictEqual(sideBlobs(patch(`index ${a}..${b} 100644`)), {
      old: a,
      new: b,
    });
    assert.deepStrictEqual(sideBlobs(patch(`index ${zeros}..${b}`)), {
      old: undefined,
      new: b,
    });
    assert.deepStrictEqual(sideBlobs(patch(`index ${a}..${zeros}`)), {
      old: a,
      new: undefined,
    });
    assert.strictEqual(
      sideBlobs('diff --git a/x.ts b/x.ts\nold mode 100644\nnew mode 100755\n'),
      undefined,
    );
  });
});
