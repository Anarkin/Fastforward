import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { clipboardText } from '../../../../lib/shared/clipboardText';

suite('Text put on the clipboard', () => {
  test('puts each NUL as ␀ on Windows, whose clipboard ends a text at a NUL and gave other apps only what came before it, and leaves the text as it is elsewhere', () => {
    assert.strictEqual(
      clipboardText('before\0after\0', 'win32'),
      'before␀after␀',
    );
    assert.strictEqual(
      clipboardText('before\0after', 'darwin'),
      'before\0after',
    );
    assert.strictEqual(
      clipboardText('before\0after', 'linux'),
      'before\0after',
    );
    assert.strictEqual(clipboardText('plain', 'win32'), 'plain');
  });
});
