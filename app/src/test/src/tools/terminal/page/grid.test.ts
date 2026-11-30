import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { gridWithin } from '../../../../../tools/terminal/page/grid';

const cell = { width: 7.2, height: 17.6 };

const nearlyWhole = (over?: number) =>
  gridWithin(
    { width: 2099, height: 1619 },
    { width: 21, height: 54 },
    { columns: 80, rows: 24 },
    1,
    over,
  );

suite('Terminal grid', () => {
  test('fills the screen with as many whole cells as fit, leaving less than a cell at the right and the bottom, rather than keeping room for a scrollbar the app hides', () => {
    assert.deepStrictEqual(
      gridWithin(
        { width: 1236, height: 622 },
        cell,
        { columns: 170, rows: 34 },
        1.25,
      ),
      { columns: 171, rows: 35 },
    );
  });

  test('takes a screen a whole number of cells wide as that many, though its width is a sum of fractions a hair short', () => {
    assert.deepStrictEqual(
      gridWithin(
        { width: 7.2 * 100 - 1e-9, height: 17.6 * 10 },
        cell,
        { columns: 90, rows: 10 },
        1.25,
      ),
      { columns: 100, rows: 10 },
    );
  });

  test('keeps the grid it has while the page has no cell to take it from', () => {
    assert.deepStrictEqual(
      gridWithin(
        { width: 500, height: 300 },
        { width: Number.NaN, height: Number.NaN },
        { columns: 80, rows: 24 },
        1,
      ),
      { columns: 80, rows: 24 },
    );
  });

  test('takes the grid from the cell of the page in whole device pixels, from the first layout on, before anything is drawn, rather than from the width xterm.js rounds its screen to, which made a screen of 190 cells hold 189 at 125%, so a terminal shown again was sized twice and dropped the text selected', () => {
    assert.deepStrictEqual(
      gridWithin(
        { width: 1368, height: 809.6 },
        cell,
        { columns: 80, rows: 24 },
        1.25,
      ),
      { columns: 190, rows: 46 },
    );
  });

  test('draws no row or column that does not fit whole while zoomed, when the window is not sized to its cells', () => {
    assert.deepStrictEqual(nearlyWhole(), { columns: 100, rows: 30 });
    assert.deepStrictEqual(nearlyWhole(0), { columns: 99, rows: 29 });
  });
});
