import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { stylesheetsRead } from './pageSources';
import { sourceFiles } from './sourceGraph';

suite('Page sources', () => {
  test('reads every stylesheet of the page for the style tests, as one left out, the canvas loaded last, could restyle what they check unseen', () => {
    assert.deepStrictEqual(
      stylesheetsRead().toSorted(),
      sourceFiles.filter((file) => file.endsWith('/style.css')).toSorted(),
    );
  });
});
