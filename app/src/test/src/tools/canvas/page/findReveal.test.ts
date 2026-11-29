import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { revealing, spotOf } from '../../../../../tools/canvas/page/findReveal';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { narrow, text, unit } from '../../../../helpers/canvasScreens';

const widths = { char: 1, of: narrow };

const board: Board = {
  nodes: [
    text('tall', 0, 0, 20, 4, 'a\nb\nc\nplan'),
    {
      id: 'group',
      type: 'group',
      x: 0,
      y: 10 * unit.height,
      width: 20 * unit.width,
      height: 10 * unit.height,
      label: 'plans',
    },
  ],
  edges: [],
};

const tallBox = { column: 0, row: 0, columns: 20, rows: 4 };

const at = (column: number, row: number, columns = 4, rows = 1) => ({
  column,
  row,
  columns,
  rows,
});

suite('Canvas find revealing a match', () => {
  test('finds where a match is drawn and the box it is in, scrolling the rows of the box as little as shows it, the box typed in by where it is scrolled to', () => {
    const tall = { id: 'tall', start: 6, end: 10 };
    assert.deepStrictEqual(
      [
        spotOf(board, unit, widths, tall, new Map()),
        spotOf(board, unit, widths, tall, new Map([['tall', 1]])),
        spotOf(
          board,
          unit,
          widths,
          { ...tall, start: 0, end: 1 },
          new Map([['tall', 2]]),
        ),
        spotOf(
          board,
          unit,
          widths,
          { id: 'tall', start: 2, end: 3 },
          new Map([['tall', 0]]),
          { id: 'tall', text: 'x\ny\nz\nplan', scroll: 1 },
        ),
        spotOf(
          board,
          unit,
          widths,
          { id: 'group', start: 0, end: 4 },
          new Map(),
        ),
        spotOf(
          board,
          unit,
          widths,
          { id: 'gone', start: 0, end: 4 },
          new Map(),
        ),
      ],
      [
        { box: at(2, 2), around: tallBox, scroll: 2 },
        { box: at(2, 2), around: tallBox, scroll: 2 },
        { box: at(2, 1, 1), around: tallBox, scroll: 0 },
        { box: at(2, 1, 1), around: tallBox, scroll: 1 },
        { box: at(3, 10), around: at(0, 10, 20, 10), scroll: undefined },
        undefined,
      ],
    );
  });

  test('pans the canvas as little as brings a match in sight with room around it, across and down alike, leaving it where it is while the match is in sight', () => {
    const view = { columns: 40, rows: 10 };
    const origin = { column: 0, row: 0 };
    const alone = (box: ReturnType<typeof at>) => ({ box, around: box });
    assert.deepStrictEqual(
      [
        revealing(origin, view, alone(at(10, 3))),
        revealing(origin, view, alone(at(100, 50))),
        revealing(origin, view, alone(at(-20, -7))),
        revealing({ column: 0, row: 0.5 }, view, alone(at(100, 3))),
        revealing(origin, { columns: 40.5, rows: 10 }, alone(at(100, 3))),
        revealing(origin, { columns: 6, rows: 2 }, alone(at(100, 50))),
      ],
      [
        { column: 0, row: 0 },
        { column: 69, row: 43 },
        { column: -25, row: -9 },
        { column: 69, row: 0.5 },
        { column: 69, row: 0 },
        { column: 99, row: 49 },
      ],
    );
  });

  test('brings the whole box of a match in sight along each way it fits in the view, and the match alone along a way the box is larger than the view', () => {
    const view = { columns: 40, rows: 10 };
    const origin = { column: 0, row: 0 };
    assert.deepStrictEqual(
      [
        revealing(origin, view, {
          box: at(100, 50),
          around: at(98, 49, 20, 4),
        }),
        revealing(origin, view, {
          box: at(100, 50),
          around: at(98, 49, 20, 30),
        }),
      ],
      [
        { column: 83, row: 45 },
        { column: 83, row: 43 },
      ],
    );
  });
});
