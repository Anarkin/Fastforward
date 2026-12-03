import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  revealGlides,
  rowPadding,
  snappedTop,
} from '../../../../lib/page/rowScroll';

suite('Scrolling by whole rows', () => {
  test('snaps a place between rows to the start of the next row, never past the end', () => {
    assert.strictEqual(snappedTop(0, 16.8, 1000), 0);
    assert.strictEqual(snappedTop(33.6, 16.8, 1000), 33.6);
    assert.strictEqual(snappedTop(20, 16.8, 1000), 33.6);
    assert.ok(Math.abs(snappedTop(33.59, 16.8, 1000) - 33.6) < 1e-9);
    assert.strictEqual(snappedTop(995, 16.8, 1000), 1000);
  });

  test('pads the end of a list by what is left of a row at the bottom of the view, so its last place starts on a row', () => {
    assert.strictEqual(rowPadding(100, 20, 1), 0);
    assert.strictEqual(rowPadding(110, 20, 1), 10);
    assert.ok(Math.abs(rowPadding(500, 16.8, 1) - 12.8) < 1e-9);
  });

  test('pads no end by a row less a device pixel or less a snap of a row, nor by less than either, as a place that close to a row is snapped to it or rounded to it by the browser, and the last row stopped a row short of the end such a padding made', () => {
    assert.deepStrictEqual(
      [
        rowPadding(119.5, 20, 1),
        rowPadding(119.5, 20, 0.25),
        rowPadding(1999.5, 200, 0.25),
        rowPadding(100.5, 20, 1),
        rowPadding(100.5, 20, 0.25),
      ],
      [0, 19.5, 0, 0, 0.5],
    );
  });

  test('glides to a row revealed without a key more than a row and at most a view away, and jumps a row or far, as a click on a row half in view and finding do, a row revealed by a key gliding however far it is', () => {
    assert.strictEqual(revealGlides(0, 380, 20, 400), true);
    assert.strictEqual(revealGlides(380, 0, 20, 400), true);
    assert.strictEqual(revealGlides(0, 400, 20, 400), true);
    assert.strictEqual(revealGlides(0, 20, 20, 400), false);
    assert.strictEqual(revealGlides(0, 8, 20, 400), false);
    assert.strictEqual(revealGlides(0, 4000, 20, 400), false);
  });
});
