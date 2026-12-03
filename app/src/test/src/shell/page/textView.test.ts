import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { defaultTextView } from '../../../../shell/page/textView';
import { defaultSettings } from '../../../helpers/fixtures';

suite('How text is shown until it is chosen', () => {
  test('wraps long lines, hides whitespace, colors code, and marks the occurrences of the word at the cursor or of the text selected, in the settings the app starts with and in the page before they reach it alike', () => {
    assert.deepStrictEqual(defaultTextView, {
      wordWrap: true,
      showWhitespace: false,
      highlightSyntax: true,
      highlightOccurrences: true,
    });
    assert.deepStrictEqual(defaultSettings().text, {
      ...defaultTextView,
      tabSize: 4,
    });
  });
});
