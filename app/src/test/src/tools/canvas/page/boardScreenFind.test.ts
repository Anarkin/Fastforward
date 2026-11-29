import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { screenOf } from '../../../../../tools/canvas/page/boardScreen';
import {
  findMarksOf,
  foundOnBoard,
} from '../../../../../tools/canvas/page/finds';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { edge, narrow, text, unit } from '../../../../helpers/canvasScreens';

const board: Board = {
  nodes: [
    {
      id: 'group',
      type: 'group',
      x: 0,
      y: 0,
      width: 30 * unit.width,
      height: 20 * unit.height,
      label: 'plans',
    },
    text('idea', 2, 2, 20, 4, 'plan the plan'),
    text('plan', 2, 12, 20, 4, 'no Plan here'),
  ],
  edges: [edge({ label: 'a plan' })],
};

function marked(current: number): string[][] {
  const found = foundOnBoard(board, { query: 'plan', options: plainSearch });
  const screen = screenOf({
    board,
    unit,
    view: { column: 0, row: 0, columns: 40, rows: 24 },
    widths: { char: 1, of: narrow },
    sought: 'the',
    findMarks: findMarksOf(found, current),
  });
  return screen.texts
    .map((block) =>
      block.rows.flatMap((row) =>
        (block.marksOf?.(row) ?? []).map(
          (mark) =>
            `${row.row.text.slice(mark.start, mark.end)}${mark.current ? '!' : ''}`,
        ),
      ),
    )
    .filter((marks) => marks.length > 0);
}

suite('Canvas find on the screen', () => {
  test('marks the matches found in the boxes, the group labels and the edge labels, the current one apart, in place of the copies of the text selected', () => {
    assert.deepStrictEqual(marked(1), [
      ['plan'],
      ['plan!', 'plan'],
      ['Plan'],
      ['plan'],
    ]);
  });
});
