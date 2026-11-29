import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { screenOf } from '../../../../../tools/canvas/page/boardScreen';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { narrow, text, unit } from '../../../../helpers/canvasScreens';

const board: Board = {
  nodes: [
    text('one', 0, 0, 20, 4, 'plan the plan'),
    text('two', 0, 6, 20, 4, 'no Plan here, a plan there'),
  ],
  edges: [],
};

function marked(sought?: string): string[][] {
  const screen = screenOf({
    board,
    unit,
    view: { column: 0, row: 0, columns: 30, rows: 12 },
    widths: { char: 1, of: narrow },
    ...(sought !== undefined && { sought }),
  });
  return screen.texts.map((block) => [
    ...new Set(
      block.rows.flatMap((row) =>
        (block.marksOf?.(row) ?? []).map(
          (mark) => `${row.row.text.slice(mark.start, mark.end)}@${mark.start}`,
        ),
      ),
    ),
  ]);
}

suite('Canvas occurrences', () => {
  test('marks every copy of the text sought in every node of the board, in its case and inside longer words too, as the views mark the occurrences of a selection', () => {
    assert.deepStrictEqual(marked('plan'), [['plan@0', 'plan@9'], ['plan@16']]);
    assert.deepStrictEqual(marked(), [[], []]);
  });
});
