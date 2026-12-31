import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import {
  boxTextPadding,
  duplicateObject,
  hitTestObject,
  moveObject,
  normalizeRect,
  objectBounds,
  paintObjectsSchema,
  resizeBox,
  withinObjectLimits,
  type BoxObject,
  type FillObject,
  type ImageObject,
  type PencilObject,
} from '../../../../../tools/paint/shared/objects';
import * as fillRuns from '../../../../../tools/paint/shared/fillRuns';
import { encodeRuns } from '../../../../../tools/paint/shared/fillRuns';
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

function fillOf(rows: readonly string[]): FillObject {
  const width = rows[0].length;
  const height = rows.length;
  return {
    id: 'f1',
    type: 'fill',
    color: '#00ff00',
    x: 0,
    y: 0,
    width,
    height,
    runs: encodeRuns(
      Uint8Array.from(
        Array.from(rows.join(''), (sign) => (sign === '@' ? 255 : 0)),
      ),
      width,
      { left: 0, top: 0, width, height },
    ),
  };
}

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
    assert.deepStrictEqual(objectBounds({ ...sampleRect, borderWidth: 3 }), {
      left: 19,
      top: 29,
      width: 103,
      height: 63,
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

    const noOpResize = resizeBox(autoText, 'e', 0, 0);
    assert.strictEqual(noOpResize, autoText);
    assert.strictEqual(noOpResize.autoWidth, true);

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

  test('measures and moves a fill as any object, refusing one of nothing', () => {
    const fill = fillOf(['@@', '@.']);
    assert.deepStrictEqual(paintObjectsSchema.decode([fill]), [fill]);
    assert.strictEqual(
      paintObjectsSchema.decode([{ ...fill, runs: new Uint8Array(0) }]),
      undefined,
    );
    assert.deepStrictEqual(objectBounds(fill), {
      left: 0,
      top: 0,
      width: 2,
      height: 2,
    });
    assert.deepStrictEqual(moveObject(fill, -10, 5), { ...fill, x: -10, y: 5 });
  });

  test('picks a fill by the pixels it fills alone, the topmost first, not by the box around them', () => {
    const ring = { ...fillOf(['@@@@', '@..@', '@@@@']), x: 10, y: 20 };
    const hit = (x: number, y: number) =>
      hitTestObject([ring], { x, y }, 7)?.id;
    assert.strictEqual(hit(10, 20), 'f1');
    assert.strictEqual(hit(13.9, 22.9), 'f1');
    assert.strictEqual(hit(13.5, 21.5), 'f1');
    assert.strictEqual(hit(11.5, 21.5), undefined);
    assert.strictEqual(hit(9.9, 20.5), undefined);
    assert.strictEqual(hit(14, 20.5), undefined);
    assert.strictEqual(hit(10.5, 23), undefined);
    const faint = { ...ring, runs: new Uint8Array([6, 127, 6, 128]) };
    assert.strictEqual(
      hitTestObject([faint], { x: 10.5, y: 20.5 }, 7),
      undefined,
    );
    assert.strictEqual(
      hitTestObject([faint], { x: 13.5, y: 22.5 }, 7)?.id,
      'f1',
    );
    assert.strictEqual(
      hitTestObject([ring, { ...ring, id: 'f2' }], { x: 10.5, y: 20.5 }, 7)?.id,
      'f2',
    );
  });

  test('picks what lies on top alone, so neither a line nor a text hidden under a fill is moved in its place, and a line above a fill first as ever', () => {
    const area: FillObject = {
      ...fillOf(['@']),
      width: 200,
      height: 200,
      runs: new Uint8Array([0xc0, 0xb8, 0x02, 255]),
    };
    const label = { ...sampleRect, borderWidth: 0, text: 'Hi' };
    for (const hidden of [sampleRect, samplePencil, label]) {
      for (const includeHollowInterior of [false, true]) {
        for (const point of [
          { x: 30, y: 12 },
          { x: 23, y: 60 },
          { x: 70, y: 60 },
        ]) {
          assert.strictEqual(
            hitTestObject([hidden, area], point, 7, { includeHollowInterior })
              ?.id,
            'f1',
          );
        }
      }
    }
    assert.strictEqual(
      hitTestObject([area, sampleRect], { x: 25, y: 60 }, 7)?.id,
      'b1',
    );
    assert.strictEqual(
      hitTestObject([area, label], { x: 70, y: 60 }, 7)?.id,
      'b1',
    );
    assert.strictEqual(
      hitTestObject([area, sampleRect], { x: 70, y: 60 }, 7)?.id,
      'f1',
    );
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

  test('enforces total fill run byte limits before copying subarrays or scanning validFillRuns', () => {
    const validSpy = vi.spyOn(fillRuns, 'validFillRuns');
    try {
      const shared = new ArrayBuffer(33 * 1024 * 1024 + 1);
      const view = new Uint8Array(shared, 1, 33 * 1024 * 1024);
      view.fill(0xff);
      const fillItem = (id: string) => ({
        id,
        type: 'fill' as const,
        color: '#00ff00',
        x: 0,
        y: 0,
        width: 2,
        height: 2,
        runs: view,
      });
      assert.strictEqual(
        paintObjectsSchema.decode([fillItem('f1'), fillItem('f2')]),
        undefined,
      );
      assert.strictEqual(validSpy.mock.calls.length, 0);

      const zeroOffset = new Uint8Array(1024 * 1024);
      const manyFills = Array.from({ length: 65 }, (_, index) => ({
        id: `m${index}`,
        type: 'fill' as const,
        color: '#00ff00',
        x: 0,
        y: 0,
        width: 2,
        height: 2,
        runs: zeroOffset,
      }));
      assert.strictEqual(withinObjectLimits(manyFills), false);
      assert.strictEqual(validSpy.mock.calls.length, 0);
      assert.strictEqual(paintObjectsSchema.decode(manyFills), undefined);
      assert.strictEqual(validSpy.mock.calls.length, 0);

      const oversized = new ArrayBuffer(64 * 1024 * 1024 + 2);
      const oversizedView = new Uint8Array(oversized, 1, 64 * 1024 * 1024 + 1);
      assert.strictEqual(
        paintObjectsSchema.decode([
          { ...fillItem('big'), runs: oversizedView },
        ]),
        undefined,
      );
      assert.strictEqual(validSpy.mock.calls.length, 0);
    } finally {
      validSpy.mockRestore();
    }
  });
});
