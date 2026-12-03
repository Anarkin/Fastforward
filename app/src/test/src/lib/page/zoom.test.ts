import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  fontSizeFor,
  fontZoomed,
  noZoom,
  pinchTurn,
  rowsBefore,
  steppedZoom,
  stillAt,
  stillPlaced,
  zoomShown,
  zoomTurn,
} from '../../../../lib/page/zoom';

const base = { size: 12, ch: 7.2, advance: 9, ratio: 1.25 };

const pinched = (times: number, scale: number) => {
  let rest = 0;
  let steps = 0;
  for (let at = 0; at < times; at++) {
    const turn = pinchTurn(rest, (-100 * Math.log(scale)) / times);
    rest = turn.rest;
    steps += turn.steps;
  }
  return steps;
};

suite('Zoom', () => {
  test('steps the zoom a device pixel of the width of a cell at a time, from half the cell of the font to three times it', () => {
    assert.strictEqual(steppedZoom(0, 1, 7), 1);
    assert.strictEqual(steppedZoom(0, -1, 7), -1);
    assert.strictEqual(steppedZoom(-3, -1, 7), -3);
    assert.strictEqual(steppedZoom(14, 1, 7), 14);
    assert.strictEqual(steppedZoom(20, 0, 7), 14);
    assert.strictEqual(steppedZoom(-9, 0, 9), -4);
    assert.strictEqual(steppedZoom(0, -5, 3), -1);
  });

  test('takes the size of the font whose character is as many device pixels wide as the step asks, so the window rounds it to them exactly', () => {
    const odd = { size: 12, ch: 7.2246, advance: 9, ratio: 1.25 };
    for (const step of [-3, 1, 5]) {
      const ch = ((fontSizeFor(step, odd) ?? Number.NaN) * odd.ch) / odd.size;
      assert.ok(
        Math.abs(ch * odd.ratio - (odd.advance + step)) < 1e-9,
        String(step),
      );
    }
    assert.strictEqual(fontSizeFor(0, odd), undefined);
  });

  test('holds a zoom kept from a screen of another scale within the steps of the cell it is drawn with now, never a font of no size', () => {
    const coarse = { size: 12, ch: 7.2246, advance: 7, ratio: 1 };
    const size = fontSizeFor(-7, coarse) ?? 0;
    assert.ok(
      Math.abs((size * coarse.ch) / coarse.size - 4) < 1e-9,
      String(size),
    );
    const grown = fontSizeFor(40, coarse) ?? 0;
    assert.ok(
      Math.abs((grown * coarse.ch) / coarse.size - 21) < 1e-9,
      String(grown),
    );
  });

  test('shows the width of a cell in percent of that of the font, and whether it can be zoomed further either way', () => {
    assert.deepStrictEqual(
      [-9, -1, 0, 1, 2, 99].map((step) => {
        const { percent, canZoomOut, canZoomIn } = zoomShown(step, base);
        return [percent, canZoomOut, canZoomIn];
      }),
      [
        [56, false, true],
        [89, true, true],
        [100, true, true],
        [111, true, true],
        [122, true, true],
        [300, true, false],
      ],
    );
    const { percent, canZoomOut, canZoomIn } = zoomShown(3, undefined);
    assert.deepStrictEqual(
      [percent, canZoomOut, canZoomIn],
      [100, false, false],
    );
  });

  test('hands a zoomed element the size of its font, how many times its cells are those of the font, which its spacing grows by, and how many times the font it is, which its proportional text grows by, and one at 100% nothing', () => {
    const coarse = { size: 12, ch: 7.2, advance: 7, ratio: 1 };
    const { scale, fontScale, fontSize } = zoomShown(7, coarse);
    assert.strictEqual(scale, 2);
    assert.ok(Math.abs(fontScale - 14 / 7.2) < 1e-9, String(fontScale));
    assert.deepStrictEqual(fontZoomed({ scale, fontScale, fontSize }), {
      'data-font-zoomed': '',
      style: {
        '--zoom': scale,
        '--text-zoom': fontScale,
        '--monospace-font-size': `${fontSize}px`,
      },
    });
    assert.deepStrictEqual(fontZoomed(zoomShown(0, base)), {});
    assert.deepStrictEqual(fontZoomed(noZoom), {});
  });

  test('counts the whole rows above a place, one a rounding short of a row as that row, and takes a view for still where a zoom left it within a pixel', () => {
    assert.strictEqual(rowsBefore(53.99, 18), 3);
    assert.strictEqual(rowsBefore(53, 18), 2);
    assert.deepStrictEqual(
      [stillAt(100, 100.6), stillAt(100, 101), stillAt(undefined, 0)],
      [true, false, false],
    );
  });

  test('takes a view at its end for still where it was placed while the place wanted is past that end, wherever the end moves to as the view is laid out, but not once it is scrolled off the end or wanted no more than it got', () => {
    const past = { top: 23712, wanted: 24100 };
    assert.deepStrictEqual(
      [
        stillPlaced(past, 23712, 23728),
        stillPlaced(past, 23728, 23728),
        stillPlaced(past, 23728.2, 23728),
        stillPlaced(past, 23000, 23728),
        stillPlaced({ top: 500, wanted: 500 }, 23728, 23728),
        stillPlaced(undefined, 23728, 23728),
      ],
      [true, true, true, false, false, false],
    );
  });

  test('zooms in a step a notch of the wheel up and out a step a notch down, whatever the pixels of a notch, adding up the strokes of a touchpad until they make a notch', () => {
    const pixels = { deltaMode: 0 };
    assert.deepStrictEqual(
      zoomTurn(0, { ...pixels, deltaY: -33, wheelDeltaY: 120 }),
      { steps: 1, rest: 0 },
    );
    assert.deepStrictEqual(
      zoomTurn(40, { ...pixels, deltaY: 200, wheelDeltaY: -240 }),
      { steps: -2, rest: 0 },
    );
    assert.deepStrictEqual(zoomTurn(0, { ...pixels, deltaY: -30 }), {
      steps: 0,
      rest: -30,
    });
    assert.deepStrictEqual(zoomTurn(-80, { ...pixels, deltaY: -30 }), {
      steps: 1,
      rest: -10,
    });
  });

  test('zooms a step for a turn of a notch of pixels a rounding short of one, as a screen at 234% hands the page a notch of 100 pixels as 99.99999714712801 with a wheelDelta of 119, and keeps no rest of it', () => {
    const short = 99.99999714712801;
    const pixels = { deltaMode: 0 };
    assert.deepStrictEqual(
      [
        zoomTurn(0, { ...pixels, deltaY: -short, wheelDeltaY: 119 }),
        zoomTurn(0, { ...pixels, deltaY: short, wheelDeltaY: -119 }),
      ],
      [
        { steps: 1, rest: 0 },
        { steps: -1, rest: 0 },
      ],
    );
  });

  test('zooms by a pinch about as far as the fingers move, however many moves it comes in', () => {
    assert.deepStrictEqual(
      [pinched(14, 1.12), pinched(1, 1.12), pinched(122, 2), pinched(122, 0.5)],
      [1, 1, 6, -6],
    );
    assert.strictEqual(pinched(14, 1.05), 0);
  });

  test('zooms by a notch with Shift, which the browser turns sideways', () => {
    assert.deepStrictEqual(
      zoomTurn(0, {
        deltaMode: 0,
        deltaX: -100,
        deltaY: 0,
        wheelDeltaX: 120,
        wheelDeltaY: 0,
      }),
      { steps: 1, rest: 0 },
    );
  });
});
