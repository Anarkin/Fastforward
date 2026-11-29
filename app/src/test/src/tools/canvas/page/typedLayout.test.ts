import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  offsetIn,
  spanUnder,
  typedLayout,
} from '../../../../../tools/canvas/page/typedLayout';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { screenOf } from '../../../../../tools/canvas/page/boardScreen';
import { screenRows } from '../../../../../tools/canvas/page/seenScreen';

const unit = { width: 7, height: 18 };

const widths = { char: 1, of: () => 1 };

const board: Board = {
  nodes: [
    {
      id: 'note',
      type: 'text',
      text: '',
      x: 2 * unit.width,
      y: unit.height,
      width: 9 * unit.width,
      height: 4 * unit.height,
    },
  ],
  edges: [],
};

const typed = (head: number) =>
  typedLayout(board, unit, widths, {
    id: 'note',
    text: 'ab cd ef gh ij',
    head,
  });

const edged = (label: string): Board => ({
  nodes: [
    { id: 'a', type: 'text', text: '', x: 0, y: 0, width: 56, height: 54 },
    {
      id: 'b',
      type: 'text',
      text: '',
      x: 168,
      y: 0,
      width: 56,
      height: 54,
    },
  ],
  edges: [
    {
      id: 'e',
      fromNode: 'a',
      fromSide: 'right',
      toNode: 'b',
      toSide: 'left',
      label,
    },
  ],
});

const scrolled = (head: number, scroll: number, scrollFree?: true) =>
  typedLayout(board, unit, widths, {
    id: 'note',
    text: 'ab cd ef gh ij',
    head,
    scroll,
    ...(scrollFree && { scrollFree }),
  })?.scroll;

suite('Canvas typed layout', () => {
  test('lays the text typed out in the node, inside its border and padding, wrapped as every view wraps a text with a column for a blank hanging at the end of a row and one for the mark of its break, scrolled so the row of the caret is the last shown once it is below them', () => {
    assert.deepStrictEqual(typed(0)?.area, {
      column: 4,
      row: 2,
      columns: 5,
      rows: 2,
      room: 6,
      wrapAt: 4,
    });
    assert.deepStrictEqual(
      typed(0)?.rows.map(({ row, from, to }) => row.text.slice(from, to)),
      ['ab ', 'cd ', 'ef ', 'gh ', 'ij'],
    );
    assert.strictEqual(typed(4)?.scroll, 0);
    assert.strictEqual(typed(14)?.scroll, 3);
    assert.strictEqual(
      typedLayout(board, unit, widths, { id: 'gone', text: '', head: 0 }),
      undefined,
    );
  });

  test('keeps the rows of a node where they were scrolled while the caret is among those shown, moving them only as far as it takes to show the row of the caret, as the editor scrolls', () => {
    assert.deepStrictEqual(
      [
        scrolled(14, 0),
        scrolled(9, 3),
        scrolled(6, 3),
        scrolled(0, 3),
        scrolled(10, 1),
        scrolled(14, 1),
        scrolled(4, 9),
      ],
      [3, 3, 2, 0, 2, 3, 1],
    );
  });

  test('takes the word or the line a double or triple click falls on among the rows the node shows where it is scrolled, typed in or not, rather than among its first rows', () => {
    const lines = 'one\ntwo\nthree four\nfive\nsix seven';
    const tall: Board = {
      nodes: [
        {
          id: 'note',
          type: 'text',
          text: lines,
          x: 2 * unit.width,
          y: unit.height,
          width: 20 * unit.width,
          height: 4 * unit.height,
        },
      ],
      edges: [],
    };
    const area = typedLayout(tall, unit, widths, {
      id: 'note',
      text: lines,
      head: 0,
    })?.area;
    assert.ok(area);
    const under = (
      row: number,
      column: number,
      scroll: number | undefined,
      typing?: { readonly head: number },
      whole: 'word' | 'line' = 'word',
    ) => {
      const span = spanUnder(
        tall,
        unit,
        widths,
        'note',
        typing === undefined
          ? undefined
          : { text: lines, anchor: typing.head, head: typing.head, scroll },
        scroll,
        { row: area.row + row, column: area.column + column },
        whole,
      );
      return span === undefined
        ? undefined
        : lines.slice(
            Math.min(span.anchor, span.head),
            Math.max(span.anchor, span.head),
          );
    };
    assert.deepStrictEqual(
      [
        under(0, 0, undefined),
        under(0, 0, 2),
        under(1, 1, 2),
        under(1, 0, 3, { head: 19 }),
        under(1, 4, 3, { head: 19 }, 'line'),
      ],
      ['one', 'three', 'five', 'six', 'six seven'],
    );
  });

  test('leaves the rows of a node where the wheel scrolled them, whatever row the caret is on, within the rows the text has', () => {
    assert.deepStrictEqual(
      [scrolled(0, 3, true), scrolled(14, 0, true), scrolled(0, 9, true)],
      [3, 0, 3],
    );
  });

  test('lays the label typed on an edge out on the row and the columns its label is drawn on, halfway along the edge and centered there as it is typed', () => {
    for (const label of ['to', 'calls it']) {
      const rows = screenRows(
        screenOf({
          board: edged(label),
          unit,
          view: { column: 0, row: 0, columns: 34, rows: 3 },
          widths,
        }),
      );
      const row = rows.findIndex((each) => each.includes(label));
      assert.deepStrictEqual(
        typedLayout(edged(label), unit, widths, {
          id: 'e',
          text: label,
          head: 0,
        })?.area,
        {
          column: rows[row]?.indexOf(label),
          row,
          columns: label.length,
          rows: 1,
          room: label.length,
          wrapAt: undefined,
        },
        label,
      );
    }
  });

  test('takes a cell pressed in the node for the place in the text under it, the rows above and below it for the first and the last', () => {
    const layout = typed(14);
    assert.ok(layout !== undefined);
    assert.strictEqual(offsetIn(layout, { column: 5, row: 2 }), 10);
    assert.strictEqual(offsetIn(layout, { column: 4, row: 3 }), 12);
    assert.strictEqual(offsetIn(layout, { column: 2, row: 0 }), 3);
    assert.strictEqual(offsetIn(layout, { column: 20, row: 9 }), 14);
  });

  test('takes a cell pressed in a group label scrolled sideways for the place in the text drawn there, as the label scrolls to keep the cursor in its border', () => {
    const grouped: Board = {
      nodes: [
        {
          id: 'g',
          type: 'group',
          x: 0,
          y: 0,
          width: 10 * unit.width,
          height: 3 * unit.height,
          label: 'Long plan',
        },
      ],
      edges: [],
    };
    const layout = typedLayout(grouped, unit, widths, {
      id: 'g',
      text: 'Long plan',
      head: 9,
    });
    assert.ok(layout !== undefined);
    assert.deepStrictEqual(
      [3, 4, 6].map((column) => offsetIn(layout, { column, row: 0 })),
      [5, 6, 8],
    );
  });
});
