import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  boxWheeled,
  wheeledScroll,
} from '../../../../../tools/canvas/page/typedWheel';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { narrow, text, unit } from '../../../../helpers/canvasScreens';

suite('Canvas wheel over a node typed in', () => {
  test('scrolls the rows of the node by the rows the wheel turns, keeping what a touchpad strokes short of a row for its next stroke, and never past the first or the last row', () => {
    const rows = { shown: 4, total: 20 };
    assert.deepStrictEqual(wheeledScroll(0, rows, 3, 0), {
      scroll: 3,
      rest: 0,
    });
    assert.deepStrictEqual(wheeledScroll(3, rows, -10, 0), {
      scroll: 0,
      rest: 0,
    });
    assert.deepStrictEqual(wheeledScroll(14, rows, 10, 0), {
      scroll: 16,
      rest: 0,
    });
    assert.deepStrictEqual(wheeledScroll(5, rows, 0.75, 0), {
      scroll: 5,
      rest: 0.75,
    });
    assert.deepStrictEqual(wheeledScroll(5, rows, 0.5, 0.75), {
      scroll: 6,
      rest: 0.25,
    });
  });

  test('scrolls the text node under the pointer whose text does not fit, typed in or not, the topmost where nodes overlap, and no group or empty canvas, which the wheel pans', () => {
    const lines = Array.from({ length: 24 }, (_, at) => `l${at}`).join('\n');
    const board: Board = {
      nodes: [
        text('below', 0, 0, 12, 8, lines),
        text('over', 6, 4, 12, 8, lines),
        { ...text('group', 30, 0, 12, 8, ''), type: 'group' },
      ],
      edges: [],
    };
    const known = { unit, widths: { char: 1, of: narrow } };
    const wheel = (column: number, row: number, typingId?: string) =>
      boxWheeled(
        board,
        typingId === undefined
          ? undefined
          : {
              id: typingId,
              session: 1,
              text: lines,
              anchor: 0,
              head: 0,
            },
        new Map([['below', 2]]),
        known,
        {
          at: { column, row },
          by: 3,
          rest: 0,
        },
      );
    assert.deepStrictEqual(wheel(1, 1), {
      id: 'below',
      typed: false,
      scroll: 5,
      rest: 0,
    });
    assert.deepStrictEqual(wheel(8, 6), {
      id: 'over',
      typed: false,
      scroll: 3,
      rest: 0,
    });
    assert.deepStrictEqual(wheel(8, 6, 'over'), {
      id: 'over',
      typed: true,
      scroll: 3,
      rest: 0,
    });
    assert.strictEqual(wheel(32, 2), undefined);
    assert.strictEqual(wheel(50, 2), undefined);
  });

  test('scrolls a box no further at a notch than a page of the rows it shows, a row less than it shows, as many rows a notch skipped most of a small box', () => {
    assert.deepStrictEqual(wheeledScroll(0, { shown: 3, total: 24 }, 10, 0), {
      scroll: 2,
      rest: 0,
    });
    assert.deepStrictEqual(wheeledScroll(20, { shown: 3, total: 24 }, -10, 0), {
      scroll: 18,
      rest: 0,
    });
    assert.deepStrictEqual(wheeledScroll(0, { shown: 2, total: 24 }, 10, 0), {
      scroll: 1,
      rest: 0,
    });
  });

  test('scrolls no node whose rows all show, leaving the wheel to pan the canvas', () => {
    assert.strictEqual(
      wheeledScroll(0, { shown: 4, total: 4 }, 3, 0),
      undefined,
    );
    assert.strictEqual(
      wheeledScroll(0, { shown: 0, total: 1 }, 3, 0),
      undefined,
    );
    assert.strictEqual(
      wheeledScroll(0, { shown: 4, total: 20 }, 0, 0),
      undefined,
    );
    const tinyBoard: Board = {
      nodes: [
        text('flat', 0, 0, 10, 2, ''),
        text('narrow', 15, 0, 2, 6, 'abcdef'),
      ],
      edges: [],
    };
    const known = { unit, widths: { char: 1, of: narrow } };
    assert.strictEqual(
      boxWheeled(tinyBoard, undefined, new Map(), known, {
        at: { column: 2, row: 1 },
        by: 3,
        rest: 0,
      }),
      undefined,
    );
    assert.strictEqual(
      boxWheeled(tinyBoard, undefined, new Map(), known, {
        at: { column: 16, row: 2 },
        by: 3,
        rest: 0,
      }),
      undefined,
    );
  });
});
