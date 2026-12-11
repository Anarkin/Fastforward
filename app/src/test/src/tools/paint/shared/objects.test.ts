import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  boxTextPadding,
  duplicateObject,
  handlePosition,
  hitTestHandle,
  hitTestObject,
  moveObject,
  normalizeRect,
  objectBounds,
  paintObjectsSchema,
  resizeBox,
  type BoxObject,
  type ImageObject,
  type PencilObject,
} from '../../../../../tools/paint/shared/objects';
import {
  defaultPaintColor,
  isPaintColor,
  paintFontSizesEm,
  paintPalette,
  paintStrokeWidths,
} from '../../../../../tools/paint/shared/palette';

const sampleRect: BoxObject = {
  id: 'b1',
  type: 'box',
  color: '#ff0000',
  borderWidth: 4,
  x: 20,
  y: 30,
  width: 100,
  height: 60,
  text: '',
  font: 'sans',
  fontSizeEm: 2,
};

const samplePencil: PencilObject = {
  id: 'p1',
  type: 'pencil',
  color: '#0000ff',
  width: 3,
  x: 10,
  y: 10,
  points: [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
  ],
};

suite('Paint shared palette and objects', () => {
  test('exposes the 16 VGA colors, stroke widths 1..12, and font sizes 1..15em', () => {
    assert.strictEqual(paintPalette.length, 16);
    assert.strictEqual(isPaintColor(defaultPaintColor), true);
    assert.strictEqual(isPaintColor('#FF00FF'), true);
    assert.strictEqual(isPaintColor('#123456'), false);
    assert.deepStrictEqual(
      paintStrokeWidths,
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    );
    assert.deepStrictEqual(
      paintFontSizesEm,
      [1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15],
    );
  });

  test('validates paint object arrays through paintObjectsSchema and rejects malformed entries', () => {
    const sampleImage: ImageObject = {
      id: 'i1',
      type: 'image',
      assetId: 'a1',
      x: 5,
      y: 6,
      width: 40,
      height: 20,
    };
    const valid = paintObjectsSchema.decode([
      samplePencil,
      sampleRect,
      sampleImage,
    ]);
    assert.deepStrictEqual(valid, [samplePencil, sampleRect, sampleImage]);
    assert.strictEqual(
      paintObjectsSchema.decode([{ ...sampleImage, assetId: '' }]),
      undefined,
    );
    assert.strictEqual(
      paintObjectsSchema.decode([{ ...sampleRect, color: '#123456' }]),
      undefined,
    );
    assert.strictEqual(
      paintObjectsSchema.decode([{ ...samplePencil, points: [] }]),
      undefined,
    );
    assert.strictEqual(
      paintObjectsSchema.decode([{ ...sampleRect, font: 'comic' }]),
      undefined,
    );
    const bigStroke: PencilObject = {
      ...samplePencil,
      points: Array.from({ length: 40_000 }, (_, i) => ({ x: i % 100, y: 0 })),
    };
    assert.strictEqual(
      paintObjectsSchema.decode([
        { ...bigStroke, id: 'p1' },
        { ...bigStroke, id: 'p2' },
        { ...bigStroke, id: 'p3' },
      ]),
      undefined,
    );
    const bigBox: BoxObject = {
      ...sampleRect,
      text: 'a'.repeat(30_000),
    };
    assert.strictEqual(
      paintObjectsSchema.decode(
        Array.from({ length: 10 }, (_, i) => ({ ...bigBox, id: `b${i}` })),
      ),
      undefined,
    );
  });

  test('computes bounds, moves, normalizes, resizes across all 8 handles, and duplicates with clamping', () => {
    assert.strictEqual(boxTextPadding(0), 0);
    assert.strictEqual(boxTextPadding(4), 8);
    assert.deepStrictEqual(objectBounds(sampleRect), {
      left: 18,
      top: 28,
      width: 104,
      height: 64,
    });
    assert.deepStrictEqual(objectBounds(samplePencil), {
      left: 8.5,
      top: 8.5,
      width: 43,
      height: 3,
    });
    assert.strictEqual(moveObject(sampleRect, 0, 0), sampleRect);
    assert.deepStrictEqual(moveObject(sampleRect, 5, -3), {
      ...sampleRect,
      x: 25,
      y: 27,
    });
    assert.deepStrictEqual(normalizeRect({ x: 30, y: 40 }, { x: 10, y: 15 }), {
      left: 10,
      top: 15,
      width: 20,
      height: 25,
    });

    const autoText: BoxObject = {
      ...sampleRect,
      borderWidth: 0,
      text: 'Hello',
      autoWidth: true,
    };
    const resizedE = resizeBox(autoText, 'e', 20, 10);
    assert.strictEqual(resizedE.width, 120);
    assert.strictEqual(resizedE.height, 60);
    assert.strictEqual(resizedE.autoWidth, false);

    const resizedNw = resizeBox(sampleRect, 'nw', 999, 999);
    assert.strictEqual(resizedNw.width, 4);
    assert.strictEqual(resizedNw.height, 4);
    assert.strictEqual(resizedNw.x, 116);
    assert.strictEqual(resizedNw.y, 86);

    const imgObj: ImageObject = {
      id: 'i1',
      type: 'image',
      assetId: 'a1',
      x: 10,
      y: 10,
      width: 40,
      height: 20,
    };
    const resizedImg = resizeBox(imgObj, 'se', 40, 5, { preserveAspect: true });
    assert.strictEqual(resizedImg.width, 80);
    assert.strictEqual(resizedImg.height, 40);
    assert.strictEqual(hitTestObject([imgObj], { x: 25, y: 18 }, 2)?.id, 'i1');

    const nw = handlePosition(sampleRect, 'nw');
    assert.deepStrictEqual(nw, { x: 20, y: 30 });
    assert.strictEqual(hitTestHandle(sampleRect, { x: 22, y: 31 }, 5), 'nw');
    assert.strictEqual(
      hitTestHandle(sampleRect, { x: 70, y: 60 }, 5),
      undefined,
    );
    const tinyBox: BoxObject = {
      ...sampleRect,
      x: 10,
      y: 10,
      width: 10,
      height: 10,
    };
    assert.strictEqual(hitTestHandle(tinyBox, { x: 20, y: 20 }, 12), 'se');

    const dup = duplicateObject(sampleRect, 'b2', 16, {
      width: 125,
      height: 95,
    });
    assert.strictEqual(dup.id, 'b2');
    assert.strictEqual(dup.x, 23);
    assert.strictEqual(dup.y, 33);
    const oddBorderBox: BoxObject = {
      ...sampleRect,
      borderWidth: 3,
      x: 10,
      y: 10,
      width: 20,
      height: 20,
    };
    const oddDup = duplicateObject(oddBorderBox, 'b3', 16, {
      width: 40,
      height: 40,
    });
    assert.strictEqual(Number.isInteger(oddDup.x), true);
    assert.strictEqual(Number.isInteger(oddDup.y), true);
  });

  test('hit-tests hollow rectangles on borders only, text boxes across their interior, and top-most objects first', () => {
    const textBox: BoxObject = {
      ...sampleRect,
      id: 't1',
      borderWidth: 0,
      x: 40,
      y: 45,
      width: 40,
      height: 20,
      text: 'Hi',
    };
    const titledRect: BoxObject = {
      ...sampleRect,
      id: 'b2',
      text: 'Label',
    };

    assert.strictEqual(
      hitTestObject([sampleRect], { x: 70, y: 60 }, 5),
      undefined,
    );
    assert.strictEqual(
      hitTestObject([sampleRect], { x: 70, y: 60 }, 5, {
        includeHollowInterior: true,
      })?.id,
      'b1',
    );
    assert.strictEqual(
      hitTestObject([sampleRect], { x: 20, y: 60 }, 5)?.id,
      'b1',
    );
    assert.strictEqual(
      hitTestObject([textBox, sampleRect], { x: 60, y: 55 }, 5)?.id,
      't1',
    );
    assert.strictEqual(
      hitTestObject([titledRect], { x: 70, y: 60 }, 5)?.id,
      'b2',
    );
    assert.strictEqual(
      hitTestObject([samplePencil], { x: 30, y: 12 }, 5)?.id,
      'p1',
    );
    assert.strictEqual(
      hitTestObject([samplePencil], { x: 30, y: 30 }, 5),
      undefined,
    );
  });
});
