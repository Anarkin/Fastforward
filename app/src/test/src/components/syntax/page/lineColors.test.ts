import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { segmentsOfLine } from '../../../../../components/syntax/page/lineColors';

suite('The colors of a line', () => {
  test('cuts a line into the pieces of its colors, the text between two colored pieces a piece of no color, so the cells color a line of a diff or of a text edited as they color a file viewed', () => {
    assert.deepStrictEqual(
      segmentsOfLine('const a = 1;', [
        { start: 0, end: 5, kind: 'keyword' },
        { start: 10, end: 11, kind: 'number' },
      ]),
      [
        { text: 'const', kind: 'keyword' },
        { text: ' a = ' },
        { text: '1', kind: 'number' },
        { text: ';' },
      ],
    );
    assert.deepStrictEqual(segmentsOfLine('plain', []), [{ text: 'plain' }]);
  });
});
