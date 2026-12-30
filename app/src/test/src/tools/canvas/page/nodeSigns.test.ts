import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { BoardNode } from '../../../../../tools/canvas/shared/board';
import {
  cutGroupLabelAt,
  signAt,
} from '../../../../../tools/canvas/page/nodeSigns';
import type { TextWidths } from '../../../../../lib/page/textWidths';

const unit = { width: 7, height: 18 };

const widths: TextWidths = {
  char: 7,
  of: () => 1,
};

const box = (column: number, row: number, columns: number, rows: number) => ({
  x: column * unit.width,
  y: row * unit.height,
  width: columns * unit.width,
  height: rows * unit.height,
});

const board = (...nodes: BoardNode[]) => ({ nodes, edges: [] });

suite('Signs of the kinds of nodes', () => {
  test('tells the kind of the file or link node whose sign is under a cell, for a tooltip to name it, and nothing for a text node or beside the sign', () => {
    const drawn = board(
      { id: 'note', type: 'text', text: '', ...box(0, 0, 6, 3) },
      { id: 'file', type: 'file', file: 'a.md', ...box(10, 0, 6, 3) },
      { id: 'link', type: 'link', url: 'https://a.b', ...box(20, 0, 6, 3) },
    );
    assert.deepStrictEqual(
      [
        { column: 3, row: 0 },
        { column: 13, row: 0 },
        { column: 23, row: 0 },
        { column: 4, row: 0 },
        { column: 3, row: 1 },
      ].map((at) => signAt(drawn, unit, at)),
      [undefined, 'file', 'link', undefined, undefined],
    );
  });

  test('tells no sign of a group, nor of a node another node is drawn over, groups drawn under the rest', () => {
    const drawn = board(
      { id: 'under', type: 'file', file: 'a.md', ...box(0, 0, 6, 3) },
      { id: 'over', type: 'link', url: 'https://a.b', ...box(2, 0, 6, 3) },
      { id: 'group', type: 'group', ...box(10, 0, 6, 3) },
      { id: 'held', type: 'file', file: 'a.md', ...box(10, 0, 6, 3) },
    );
    assert.strictEqual(signAt(drawn, unit, { column: 3, row: 0 }), undefined);
    assert.strictEqual(signAt(drawn, unit, { column: 5, row: 0 }), 'link');
    assert.strictEqual(signAt(drawn, unit, { column: 13, row: 0 }), 'file');
    assert.strictEqual(
      signAt(board({ id: 'group', type: 'group', ...box(0, 0, 6, 3) }), unit, {
        column: 3,
        row: 0,
      }),
      undefined,
    );
  });

  test('finds a cut group label under its top-border label cells, ignoring fitting labels, active typing, and labels covered by another node', () => {
    const drawn = board(
      {
        id: 'outer',
        type: 'group',
        label: 'A very long group heading',
        ...box(0, 0, 12, 8),
      },
      {
        id: 'inner',
        type: 'group',
        label: 'Fits',
        ...box(2, 2, 12, 4),
      },
      {
        id: 'cover',
        type: 'text',
        text: 'hi',
        ...box(6, 0, 6, 3),
      },
    );

    const hit = cutGroupLabelAt(drawn, unit, widths, { column: 4, row: 0 });
    assert.deepStrictEqual(hit, {
      id: 'outer',
      label: 'A very long group heading',
      area: {
        column: 3,
        row: 0,
        columns: 6,
        rows: 1,
        room: 6,
        wrapAt: undefined,
      },
    });
    assert.strictEqual(
      cutGroupLabelAt(drawn, unit, widths, { column: 2, row: 0 }),
      undefined,
    );
    assert.strictEqual(
      cutGroupLabelAt(drawn, unit, widths, { column: 7, row: 0 }),
      undefined,
    );
    assert.strictEqual(
      cutGroupLabelAt(drawn, unit, widths, { column: 4, row: 0 }, 'outer'),
      undefined,
    );
    assert.strictEqual(
      cutGroupLabelAt(drawn, unit, widths, { column: 6, row: 2 }),
      undefined,
    );
  });
});
