import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  canvasSizeLimit,
  hasEdits,
  resizedArea,
  resizeScene,
  type PaintScene,
} from '../../../../../tools/paint/shared/canvas';
import type { ImageObject } from '../../../../../tools/paint/shared/objects';

const size = { width: 100, height: 60 };

const pasted: ImageObject = {
  id: 'i1',
  type: 'image',
  assetId: 'a1',
  x: 10,
  y: 20,
  width: 30,
  height: 15,
};

const untouched: PaintScene = { objects: [pasted] };

suite('Paint canvas area', () => {
  test('moves only the edges a handle is on, the opposite ones staying where they are', () => {
    assert.deepStrictEqual(resizedArea(size, 'e', 25, 99, size), {
      left: 0,
      top: 0,
      width: 125,
      height: 60,
    });
    assert.deepStrictEqual(resizedArea(size, 's', 99, -10, size), {
      left: 0,
      top: 0,
      width: 100,
      height: 50,
    });
    assert.deepStrictEqual(resizedArea(size, 'se', -20, 15, size), {
      left: 0,
      top: 0,
      width: 80,
      height: 75,
    });
    assert.deepStrictEqual(resizedArea(size, 'nw', -30, 10, size), {
      left: -30,
      top: 10,
      width: 130,
      height: 50,
    });
    assert.deepStrictEqual(resizedArea(size, 'ne', 5, -5, size), {
      left: 0,
      top: -5,
      width: 105,
      height: 65,
    });
    assert.deepStrictEqual(resizedArea(size, 'sw', 40, 40, size), {
      left: 40,
      top: 0,
      width: 60,
      height: 100,
    });
  });

  test('keeps at least a pixel and at most the limit of a side, an image past the limit already growing back to its own size alone', () => {
    assert.deepStrictEqual(resizedArea(size, 'nw', 999, 999, size), {
      left: 99,
      top: 59,
      width: 1,
      height: 1,
    });
    assert.deepStrictEqual(resizedArea(size, 'se', 1e6, 1e6, size), {
      left: 0,
      top: 0,
      width: canvasSizeLimit,
      height: canvasSizeLimit,
    });
    const wide = { width: canvasSizeLimit + 500, height: 10 };
    assert.strictEqual(
      resizedArea(wide, 'e', 50, 0, wide).width,
      canvasSizeLimit + 500,
    );
    const cut = resizedArea(wide, 'w', 300, 0, wide);
    assert.strictEqual(cut.width, canvasSizeLimit + 200);
    assert.strictEqual(
      resizedArea(cut, 'e', 9000, 0, wide).width,
      canvasSizeLimit + 500,
    );
  });

  test('extends and shrinks the area without stretching anything, moving the image and its objects together as the top left moves', () => {
    const grown = resizeScene(
      untouched,
      size,
      { left: -30, top: 10, width: 130, height: 50 },
      '#111111',
    );
    assert.deepStrictEqual(grown, {
      objects: [{ ...pasted, x: 40, y: 10 }],
      canvas: { x: 30, y: -10, width: 130, height: 50, background: '#111111' },
    });
    assert.strictEqual(hasEdits(grown), true);

    const again = resizeScene(
      grown,
      size,
      { left: 0, top: 0, width: 140, height: 50 },
      '#ffffff',
    );
    assert.deepStrictEqual(again.canvas, {
      x: 30,
      y: -10,
      width: 140,
      height: 50,
      background: '#111111',
    });
  });

  test('is the same scene when nothing moved, and has no area of its own once it is back on the image', () => {
    assert.strictEqual(
      resizeScene(untouched, size, { left: 0, top: 0, ...size }, '#ffffff'),
      untouched,
    );
    const blank: PaintScene = { objects: [] };
    const grown = resizeScene(
      blank,
      size,
      { left: -5, top: 0, width: 105, height: 60 },
      '#ffffff',
    );
    const back = resizeScene(
      grown,
      size,
      { left: 5, top: 0, width: 100, height: 60 },
      '#ffffff',
    );
    assert.deepStrictEqual(back, { objects: [] });
    assert.strictEqual(hasEdits(grown), true);
    assert.strictEqual(hasEdits(back), false);
    assert.strictEqual(hasEdits(untouched), true);
  });
});
