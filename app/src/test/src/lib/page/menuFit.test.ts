import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { menuFit, type MenuFit } from '../../../../lib/page/menuFit';

const view = { width: 1402, height: 900, ratio: 1.25 };

const movedBy = (left: number, right: number) =>
  menuFit(undefined, { left, right, top: 72 }, 66, false, view)?.moved ?? 0;

suite('Fitting a menu into the window', () => {
  test('moves a menu running past the right edge of the window back inside by as much, but never past the left edge', () => {
    assert.deepStrictEqual(
      menuFit(
        undefined,
        { left: 823.2, right: 1485.6, top: 72.2 },
        66,
        false,
        view,
      ),
      { tallest: undefined, moved: 88 },
    );
    assert.deepStrictEqual(
      menuFit(undefined, { left: 10, right: 1500, top: 72 }, 66, false, view),
      { tallest: undefined, moved: 6 },
    );
  });

  test('places a menu on whole device pixels, rounding toward the inside of the window, as one hanging from a button of a fraction of a device pixel wide, or moved by such a fraction, drew its edges and its text blurred and its corners unrounded at 125%', () => {
    const boxes = [
      [823.2, 1485.6],
      [-0.3, 300],
      [10, 1500],
      [1121.825, 1381.825],
    ] as const;
    assert.deepStrictEqual(
      boxes.map(([left, right]) => {
        const placed = (left - movedBy(left, right)) * view.ratio;
        return Math.abs(placed - Math.round(placed)) < 1e-6;
      }),
      [true, true, true, true],
    );
    assert.ok(1485.6 - movedBy(823.2, 1485.6) <= view.width - 4);
    assert.ok(-0.3 - movedBy(-0.3, 300) >= 4);
  });

  test('moves a menu running past the left edge of the window, as one opened leftward from a button at the end of a bar, back inside by as much', () => {
    assert.deepStrictEqual(
      menuFit(undefined, { left: -100, right: 300, top: 72 }, 66, false, view),
      { tallest: undefined, moved: -104 },
    );
  });

  test('leaves a menu with no width where it is, as one not laid out measures nothing and moves no measure, so moving it again and again never ends', () => {
    assert.strictEqual(
      menuFit(
        { tallest: undefined, moved: -4 },
        { left: 0, right: 0, top: 0 },
        0,
        false,
        view,
      ),
      undefined,
    );
  });

  test('ends a menu that opens upward from a bar at the bottom of the window at the top of the room above it, as its top ran past the top of a short window', () => {
    assert.deepStrictEqual(
      menuFit(
        undefined,
        { left: 100, right: 300, top: -50, bottom: 250 },
        300,
        true,
        view,
        'up',
      ),
      { tallest: 250 - 4, moved: 0 },
    );
  });

  test('leaves a menu inside the window where it is', () => {
    assert.strictEqual(
      menuFit(undefined, { left: 100, right: 300, top: 72 }, 66, false, view),
      undefined,
    );
  });

  test('keeps a menu moved inside the window where it is once it measures less than half a device pixel past the edge, as at 125% a menu moved in ran 0.00006 pixels past it at every measure without moving, and moving it by that again and again crashed the page', () => {
    assert.strictEqual(
      menuFit(
        { tallest: undefined, moved: 87.60296630859375 },
        { left: 735.6000366210938, right: 1398.00006103515625, top: 72.2 },
        66,
        false,
        view,
      ),
      undefined,
    );
  });

  test('keeps a menu put on the device pixels where it is once it measures as it was put, though that is half a device pixel from where it hangs, as at 100% a menu hanging at half a pixel was put there again at every measure and never held still', () => {
    assert.strictEqual(
      menuFit(
        { tallest: undefined, moved: -0.5 },
        { left: 101, right: 301, top: 72 },
        66,
        false,
        { ...view, ratio: 1 },
      ),
      undefined,
    );
  });

  test('keeps a menu put on the device pixels where it is though it measures a 64th of a pixel off, as Chromium measures in 64ths, and a menu put nearly a device pixel from where it would hang was put again at every measure until React gave up', () => {
    const first = menuFit(
      undefined,
      { left: 823.2, right: 1485.28, top: 72 },
      66,
      false,
      view,
    );
    assert.ok(first);
    const off = 1 / 64;
    assert.strictEqual(
      menuFit(
        first,
        {
          left: 823.2 - first.moved + off,
          right: 1485.28 - first.moved + off,
          top: 72,
        },
        66,
        false,
        view,
      ),
      undefined,
    );
  });

  test('settles every menu within three fits wherever it hangs, whatever its width and the scale, though each measure is up to a 64th of a pixel off, as one that never settled hung the page', () => {
    const unsettled: string[] = [];
    for (const ratio of [1, 1.25, 1.5, 1.75, 2]) {
      for (let left = -60; left < 1460; left += 7.3) {
        for (const width of [120.4, 260, 662.4]) {
          const scale = { ...view, ratio };
          let fit: MenuFit | undefined;
          let fits = 0;
          for (let measure = 0; measure < 12; measure++) {
            const off = ((measure % 3) - 1) / 64;
            const moved = fit?.moved ?? 0;
            const next = menuFit(
              fit,
              {
                left: left - moved + off,
                right: left + width - moved + off,
                top: 72,
              },
              66,
              false,
              scale,
            );
            if (next !== undefined) {
              fit = next;
              fits += 1;
            }
          }
          if (fits > 3) {
            unsettled.push(`${ratio} ${left} ${width}: ${fits}`);
          }
        }
      }
    }
    assert.deepStrictEqual(unsettled.slice(0, 5), []);
  });

  test('moves a menu again once it measures half a device pixel or more from where it was put, as when the window was narrowed', () => {
    assert.deepStrictEqual(
      menuFit(
        { tallest: undefined, moved: 87.6 },
        { left: 735.6, right: 1398.4, top: 72.2 },
        66,
        false,
        view,
      ),
      { tallest: undefined, moved: 1398.4 + 87.6 - (1402 - 4) },
    );
  });

  test('ends a menu that scrolls at the bottom of the room below it, and only once that room changes by half a device pixel', () => {
    const room = 900 - 72.2 - 4;
    assert.deepStrictEqual(
      menuFit(
        undefined,
        { left: 100, right: 300, top: 72.2 },
        2000,
        true,
        view,
      ),
      { tallest: room, moved: 0 },
    );
    assert.strictEqual(
      menuFit(
        { tallest: room, moved: 0 },
        { left: 100, right: 300, top: 72.2 + 0.0001 },
        2000,
        true,
        view,
      ),
      undefined,
    );
    assert.strictEqual(
      menuFit(
        undefined,
        { left: 100, right: 300, top: 72.2 },
        2000,
        false,
        view,
      ),
      undefined,
    );
  });
});
