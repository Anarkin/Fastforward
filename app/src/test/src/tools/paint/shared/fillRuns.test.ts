import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  coverageAt,
  encodeRuns,
  fillRects,
} from '../../../../../tools/paint/shared/fillRuns';

suite('Paint fill runs', () => {
  test('keeps how far each pixel is covered, read back pixel by pixel and as the rectangles to draw', () => {
    const coverage = Uint8Array.from([
      9, 0, 0, 0, 0, 9, 9, 40, 255, 255, 0, 9, 9, 255, 255, 255, 200, 9,
    ]);
    const box = { left: 1, top: 0, width: 4, height: 3 };
    const runs = encodeRuns(coverage, 6, box);
    const area = { x: 10, y: 20, width: 4, height: 3, runs };
    const read = Array.from({ length: 12 }, (_, at) =>
      coverageAt(area, { x: 10.5 + (at % 4), y: 20.5 + Math.floor(at / 4) }),
    );
    assert.deepStrictEqual(
      read,
      [0, 0, 0, 0, 40, 255, 255, 0, 255, 255, 255, 200],
    );
    assert.strictEqual(coverageAt(area, { x: 9.9, y: 21 }), 0);
    assert.strictEqual(coverageAt(area, { x: 14, y: 21 }), 0);
    assert.strictEqual(coverageAt(area, { x: 10, y: 23 }), 0);
    assert.deepStrictEqual(fillRects(area), [
      { left: 0, top: 1, width: 1, height: 1, level: 40 },
      { left: 1, top: 1, width: 2, height: 1, level: 255 },
      { left: 0, top: 2, width: 3, height: 1, level: 255 },
      { left: 3, top: 2, width: 1, height: 1, level: 200 },
    ]);
  });

  test('takes runs that stop early or go on past the area for what of it they tell', () => {
    const area = { x: 0, y: 0, width: 4, height: 2 };
    assert.deepStrictEqual(
      fillRects({ ...area, runs: Uint8Array.from([1, 0, 200, 1, 255, 9]) }),
      [
        { left: 1, top: 0, width: 3, height: 1, level: 255 },
        { left: 0, top: 1, width: 4, height: 1, level: 255 },
      ],
    );
    assert.deepStrictEqual(
      fillRects({ ...area, runs: Uint8Array.from([2, 255]) }),
      [{ left: 0, top: 0, width: 2, height: 1, level: 255 }],
    );
    assert.strictEqual(
      coverageAt({ ...area, runs: Uint8Array.from([2, 255]) }, { x: 3, y: 1 }),
      0,
    );
    assert.deepStrictEqual(
      fillRects({ ...area, runs: Uint8Array.from([3]) }),
      [],
    );
  });
});
