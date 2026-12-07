import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { rasterized } from '../../../../scripts/icons/raster.mts';

suite('Raster', () => {
  test('gives a pixel a shape half covers the color of the shape alone, at half its opacity, so nothing drawn under the shape shows through its edge', () => {
    const rgba = rasterized(
      (x) => (x < 0.5 ? [250, 180, 4] : x < 1 ? undefined : [26, 115, 232]),
      2,
    );
    assert.deepStrictEqual([...rgba.subarray(0, 4)], [250, 180, 4, 128]);
    assert.deepStrictEqual([...rgba.subarray(4, 8)], [26, 115, 232, 255]);
  });
});
