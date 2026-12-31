import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { comparedNotes } from '../../../../../tools/diff/page/comparedNotes';
import type { CompareView } from '../../../../../tools/diff/shared/protocol';

const compared = (
  patch: string,
  more: Partial<CompareView> = {},
): CompareView => ({
  tab: '1',
  name: 'two.bin',
  old: '/a/one.bin',
  new: '/a/two.bin',
  patch,
  entire: false,
  version: 1,
  ...more,
});

suite('Notes of two files compared', () => {
  test('says two files differ as binary files or in their mode in the row of their path, as the header that said so is left out of the diff of two files', () => {
    assert.deepStrictEqual(
      comparedNotes(
        compared(
          [
            'diff --git a/one.bin b/two.bin',
            'index 1111111..2222222 100644',
            'Binary files a/one.bin and b/two.bin differ',
          ].join('\n'),
        ),
      ),
      ['Binary file'],
    );
    assert.deepStrictEqual(
      comparedNotes(
        compared(
          [
            'diff --git a/run.sh b/run.sh',
            'old mode 100644',
            'new mode 100755',
          ].join('\n'),
        ),
      ),
      ['Mode changed from 100644 to 100755'],
    );
  });

  test('says two files are identical once, and how they were read, without a note of the patch saying the same again', () => {
    assert.deepStrictEqual(comparedNotes(compared('', { same: 'identical' })), [
      'Identical',
    ]);
  });

  test('reads only the patch header before hunks when extracting binary and mode notes', () => {
    const hugeBody = '+line\n'.repeat(200_000);
    const patch = [
      'diff --git a/run.sh b/run.sh',
      'old mode 100644',
      'new mode 100755',
      'index 1111111..2222222',
      '--- a/run.sh',
      '+++ b/run.sh',
      '@@ -1 +1,200001 @@',
      hugeBody,
    ].join('\n');
    const started = performance.now();
    assert.deepStrictEqual(comparedNotes(compared(patch)), [
      'Mode changed from 100644 to 100755',
    ]);
    assert.ok(performance.now() - started < 50);
  });
});
