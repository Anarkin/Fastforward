import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  revealGlides,
  rowPadding,
  snappedTop,
} from '../../../../lib/page/rowScroll';

suite('Scrolling by whole rows', () => {
  test('snaps a place between rows to the start of the next row, never past the end, keeping tall thumbnail rows from swallowing whole-pixel offsets', () => {
    assert.strictEqual(snappedTop(0, 16.8, 1000), 0);
    assert.strictEqual(snappedTop(33.6, 16.8, 1000), 33.6);
    assert.strictEqual(snappedTop(20, 16.8, 1000), 33.6);
    assert.ok(Math.abs(snappedTop(33.59, 16.8, 1000) - 33.6) < 1e-9);
    assert.strictEqual(snappedTop(995, 16.8, 1000), 1000);
    assert.strictEqual(snappedTop(2, 214, 10000), 214);
    assert.strictEqual(snappedTop(214.04, 214, 10000), 214);
  });

  test('pads the end of a list by what is left of a row at the bottom of the view, so its last place starts on a row', () => {
    assert.strictEqual(rowPadding(100, 20, 1), 0);
    assert.strictEqual(rowPadding(110, 20, 1), 10);
    assert.ok(Math.abs(rowPadding(500, 16.8, 1) - 12.8) < 1e-9);
    assert.strictEqual(rowPadding(640, 214, 1), 212);
  });

  test('pads no end by less than a device pixel or the snap tolerance, nor within less than either of a whole row, while still padding a view a full device pixel short of a row even when float32 box measurements shave a hair off the remainder', () => {
    assert.deepStrictEqual(
      [
        rowPadding(119.5, 20, 1),
        rowPadding(119.5, 20, 0.25),
        rowPadding(1999.96, 200, 0.01),
        rowPadding(1999.5, 200, 0.25),
        rowPadding(100.5, 20, 1),
        rowPadding(100.5, 20, 0.25),
      ],
      [0, 19.5, 0, 199.5, 0, 0.5],
    );
    const rowAt125 = Math.fround(22 / 1.25);
    const viewportLessOneDevicePixel = Math.fround((39 * 22) / 1.25) - 0.8;
    assert.ok(
      Math.abs(
        rowPadding(viewportLessOneDevicePixel, rowAt125, 0.8) -
          (rowAt125 - 0.8),
      ) < 1e-4,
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
