import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  scrollAtPointer,
  thumbAt,
} from '../../../../../tools/canvas/page/thumbDrag';
import { thumbOf } from '../../../../../tools/canvas/page/textBlocks';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { narrow, text, unit } from '../../../../helpers/canvasScreens';

const lines = Array.from({ length: 24 }, (_, at) => `l${at}`).join('\n');

const board: Board = {
  nodes: [
    text('notes', 0, 0, 12, 8, lines),
    text('short', 20, 0, 12, 8, 'short'),
  ],
  edges: [],
};

const known = { unit, widths: { char: 1, of: narrow } };

const at = (column: number, row: number) =>
  thumbAt(board, undefined, new Map([['notes', 9]]), known, {
    column,
    row,
  });

suite('Canvas thumb of a box', () => {
  test('takes a press on the thumb in the right border of a text node whose text does not fit for its scrollbar, and none on the rest of that border, which sizes the node, its corners, a node whose text fits or elsewhere', () => {
    assert.deepStrictEqual(at(11, 3), {
      id: 'notes',
      typed: false,
      top: 1,
      shown: 6,
      total: 24,
      scroll: 9,
      thumb: { top: 2, rows: 2 },
    });
    assert.strictEqual(at(11, 0), undefined);
    assert.strictEqual(at(11, 7), undefined);
    assert.strictEqual(at(10, 3), undefined);
    assert.strictEqual(at(11, 1), undefined);
    assert.strictEqual(at(11, 6), undefined);
    assert.strictEqual(at(31, 3), undefined);
  });

  test('scrolls so the thumb stays under the pointer where it was grabbed, the track pressed outside the thumb centering it on the pointer, within the first and the last row', () => {
    const track = { top: 1, shown: 6, total: 24 };
    assert.strictEqual(scrollAtPointer(track, 1, 0), 0);
    assert.strictEqual(scrollAtPointer(track, 2, 0), 5);
    assert.strictEqual(scrollAtPointer(track, 3, 0), 9);
    assert.strictEqual(scrollAtPointer(track, 5, 0), 18);
    assert.strictEqual(scrollAtPointer(track, 4, 1), 9);
    assert.strictEqual(scrollAtPointer(track, 9, 0), 18);
    assert.strictEqual(scrollAtPointer(track, -4, 0), 0);
  });

  test('draws no thumb in a box that shows one row, as it would fill the track and could tell nothing', () => {
    assert.strictEqual(thumbOf(1, 10, 3), undefined);
    assert.deepStrictEqual(thumbOf(6, 24, 9), { top: 2, rows: 2 });
  });

  test('ignores clicks on the right border of a 2-column-wide text node that renders no text or thumb', () => {
    const narrowBoard: Board = {
      nodes: [text('thin', 0, 0, 2, 8, lines)],
      edges: [],
    };
    assert.strictEqual(
      thumbAt(narrowBoard, undefined, new Map(), known, { column: 1, row: 1 }),
      undefined,
    );
  });
});
