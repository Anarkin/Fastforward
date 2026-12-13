import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  placedIn,
  thickened,
} from '../../../../../tools/paint/page/layerThumbnail';
import type {
  BoxObject,
  PencilObject,
} from '../../../../../tools/paint/shared/objects';

const tile = { width: 110, height: 50 };

suite('Paint layer thumbnails', () => {
  test('crops to the object, shrunk to fit with room around it and in the middle, rather than showing it as small as it is in the whole image', () => {
    assert.deepStrictEqual(
      placedIn({ left: 1000, top: 500, width: 200, height: 40 }, tile, 5),
      { scale: 0.5, x: 5 - 500, y: 15 - 250 },
    );
    assert.deepStrictEqual(
      placedIn({ left: 0, top: 0, width: 80, height: 400 }, tile, 5),
      { scale: 0.1, x: 51, y: 5 },
    );
  });

  test('enlarges a small object no more than twice, so a dot stays a dot', () => {
    assert.deepStrictEqual(
      placedIn({ left: 10, top: 10, width: 5, height: 5 }, tile, 5),
      { scale: 2, x: 30, y: 0 },
    );
  });

  test('keeps a thin stroke wide enough to be seen however far it is shrunk, and leaves a wide one and a text without a border as they are', () => {
    const stroke: PencilObject = {
      id: 'p1',
      type: 'pencil',
      color: '#ff0000',
      width: 2,
      x: 0,
      y: 0,
      points: [{ x: 0, y: 0 }],
    };
    const box: BoxObject = {
      id: 'b1',
      type: 'box',
      color: '#ff0000',
      borderWidth: 12,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      text: '',
      font: 'sans',
      fontSizeEm: 2,
    };
    assert.deepStrictEqual(thickened(stroke, 20), { ...stroke, width: 20 });
    assert.strictEqual(thickened(stroke, 1), stroke);
    assert.deepStrictEqual(thickened(box, 20), { ...box, borderWidth: 20 });
    assert.strictEqual(thickened(box, 10), box);
    const text = { ...box, borderWidth: 0, text: 'Hi' };
    assert.strictEqual(thickened(text, 20), text);
  });
});
