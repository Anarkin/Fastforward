import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { read, sourceFiles } from './helpers/sourceGraph';

suite('Searching', () => {
  test('matches what people type only through the two ways the app searches, the filter, which narrows a list to what holds every word anywhere, and the find, which finds a phrase in what is shown, both folding the text alike, so no list or find drifts from the others', () => {
    const matchers = ['lib/shared/filter.ts', 'lib/shared/textMatches.ts'];
    const finds = [
      ...matchers,
      'components/diff/page/find.ts',
      'components/editing/page/find.ts',
      'components/encodings/main/textFind.ts',
      'components/viewer/page/markPieces.ts',
      'lib/main/patternSearch.ts',
      'tools/canvas/page/finds.ts',
      'tools/viewer/page/markdownFind.ts',
      'tools/terminal/page/screenFind.ts',
    ];
    const code = sourceFiles.filter((file) => /\.tsx?$/.test(file));
    assert.deepStrictEqual(
      code.filter(
        (file) =>
          !matchers.includes(file) &&
          (/\bfolded\b/.test(read(file)) ||
            /toLowerCase\(\)\s*\.\s*(?:includes|indexOf|startsWith)\(/.test(
              read(file),
            )),
      ),
      [],
    );
    assert.deepStrictEqual(
      code.filter(
        (file) => !finds.includes(file) && /\bmatchesIn\b/.test(read(file)),
      ),
      [],
    );
  });
});
