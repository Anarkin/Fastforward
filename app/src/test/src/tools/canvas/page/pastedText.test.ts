import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { pastedText } from '../../../../../tools/canvas/page/pastedText';

suite('Text pasted into a canvas', () => {
  test('breaks the lines of a text pasted into a node as a canvas breaks them, at LF alone, as the clipboard of Windows ended them in CRLF, which the node kept, its lines ending two ways', () => {
    assert.strictEqual(
      pastedText('one\r\ntwo\rthree\nfour', false),
      'one\ntwo\nthree\nfour',
    );
  });

  test('pastes the lines of a text into a label as one line, each break of whatever kind a space', () => {
    assert.strictEqual(
      pastedText('one\r\ntwo\rthree\n\nfour', true),
      'one two three four',
    );
  });
});
