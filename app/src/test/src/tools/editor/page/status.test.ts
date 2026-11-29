import * as assert from 'node:assert';
import { EditorSelection, EditorState } from '@codemirror/state';
import { suite, test } from 'vitest';
import { bullet } from '../../../../../lib/page/chipTexts';
import { sizedStatus, statusOf } from '../../../../../tools/editor/page/status';
import { plainCells } from '../../../../../lib/page/cellTable';
import { indentionOf } from '../../../../../tools/editor/page/indent';
import { Text } from '@codemirror/state';

const stateOf = (doc: string, selection: EditorSelection) =>
  EditorState.create({
    doc,
    selection,
    extensions: EditorState.allowMultipleSelections.of(true),
  });

const size = (said: string) => ({ said, hint: 'Size in bytes' });

suite('Editor status', () => {
  test('tells the size of the file first, as the viewer tells it, then the rest, and the rest alone while the size is unknown', () => {
    assert.deepStrictEqual(sizedStatus(39000, [['Col 4']]), [
      bullet,
      size('39,000'),
      ['Col 4'],
    ]);
    assert.deepStrictEqual(sizedStatus(1, undefined), [bullet, size('1')]);
    assert.deepStrictEqual(sizedStatus(undefined, [['Col 1']]), [['Col 1']]);
    assert.strictEqual(sizedStatus(undefined, undefined), undefined);
  });

  test('gives the column of the cursor counted in cells, without the line it is on', () => {
    assert.deepStrictEqual(
      statusOf(stateOf('one\nlet a;\n', EditorSelection.single(7)), plainCells),
      [bullet, 'Col 4'],
    );
  });

  test('counts a tab to the stop the file sets, as the editor draws it, rather than to the stop of the settings', () => {
    const doc = String.fromCharCode(9) + 'x';
    const state = EditorState.create({
      doc,
      selection: EditorSelection.single(2),
      extensions: indentionOf(Text.of([doc]), {
        tabSize: { size: 2, key: 'tab_width' },
      }),
    });
    assert.deepStrictEqual(statusOf(state, plainCells), [bullet, 'Col 4']);
  });

  test('adds the characters selected, as they are seen, on every line of the selection', () => {
    assert.deepStrictEqual(
      statusOf(stateOf('one\ntwo\n', EditorSelection.single(1, 6)), plainCells),
      [bullet, 'Col 3', bullet, '5 characters selected'],
    );
    assert.deepStrictEqual(
      statusOf(stateOf('e\u0301', EditorSelection.single(0, 2)), plainCells),
      [bullet, 'Col 2', bullet, '1 character selected'],
    );
  });

  test('adds the cursors once there are several, with the characters selected by all of them', () => {
    assert.deepStrictEqual(
      statusOf(
        stateOf(
          'let a;\nlet b;\nlet c;\n',
          EditorSelection.create(
            [
              EditorSelection.range(0, 3),
              EditorSelection.range(7, 10),
              EditorSelection.cursor(14),
            ],
            1,
          ),
        ),
        plainCells,
      ),
      [bullet, 'Col 4', bullet, '6 characters selected', '3 cursors'],
    );
    assert.deepStrictEqual(
      statusOf(
        stateOf(
          'ab\ncd\n',
          EditorSelection.create([
            EditorSelection.cursor(1),
            EditorSelection.cursor(4),
          ]),
        ),
        plainCells,
      ),
      [bullet, 'Col 2', '2 cursors'],
    );
  });
});
