import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { clipInside } from '../../../../lib/page/cursor';
import { keptAcross, rowOf } from '../../../../shell/page/areaCaret';

const cell = (left: number) => ({ left, top: 0, width: 8, height: 18 });

suite('Cursor of a box of several lines', () => {
  test('counts the row a character stands on from the middle of its glyph, as a glyph is shorter or taller than its row', () => {
    assert.deepStrictEqual(
      [
        { top: 1.5, height: 15 },
        { top: 19.5, height: 15 },
        { top: 34, height: 22 },
        { top: 35.2, height: 17.6 },
      ].map((glyph, at) => rowOf(glyph, at === 3 ? 17.6 : 18)),
      [0, 1, 2, 2],
    );
  });

  test('keeps the cursor whole within the box at the end of a full row, where there is no room left beside the text, moving a bar no further than its own width', () => {
    const box = { left: 10, width: 100 };
    assert.deepStrictEqual(
      [cell(10), cell(102), cell(109.9), cell(114)].map(
        (each) => keptAcross(each, box).left,
      ),
      [10, 102, 102, 102],
    );
    assert.strictEqual(keptAcross({ ...cell(10), width: 120 }, box).left, 10);
    assert.deepStrictEqual(
      [cell(106), cell(110)].map((each) => keptAcross(each, box, 2)),
      [cell(106), cell(108)],
    );
  });

  test('cuts the cursor at each edge of the box, so a row scrolled out of it shows none', () => {
    const shown = { left: 0, top: 0, width: 100, height: 36 };
    assert.strictEqual(
      clipInside({ left: 10, top: 30, width: 8, height: 18 }, shown),
      'inset(-30px -82px 12px -10px)',
    );
    assert.strictEqual(
      clipInside({ left: 10, top: 54, width: 8, height: 18 }, shown),
      'inset(-54px -82px 36px -10px)',
    );
  });
});
