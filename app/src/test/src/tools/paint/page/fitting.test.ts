import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  blankSize,
  canvasFrameRoom,
  fittedSize,
  framedArea,
  viewSize,
} from '../../../../../tools/paint/page/fitting';
import {
  canvasSizeLimit,
  clampedBlankSize,
  maxBlankPixels,
} from '../../../../../tools/paint/shared/canvas';
import { paintToHostDecoder } from '../../../../../tools/paint/shared/protocol';

suite('Paint fitting', () => {
  test('fits the canvas into the view with room around it for the handles that resize it, as they stand outside of it, and never draws it larger than it is', () => {
    const view = { width: 1000, height: 500 };
    const room = 2 * canvasFrameRoom;
    assert.deepStrictEqual(fittedSize({ width: 2000, height: 100 }, view), {
      width: 1000 - room,
      height: (100 * (1000 - room)) / 2000,
    });
    const tall = fittedSize({ width: 600, height: 5000 }, view);
    assert.ok(Math.abs(tall.height - (500 - room)) < 1e-9);
    assert.deepStrictEqual(fittedSize({ width: 40, height: 30 }, view), {
      width: 40,
      height: 30,
    });
    assert.deepStrictEqual(
      fittedSize({ width: 40, height: 40 }, { width: 10, height: 10 }),
      { width: 1, height: 1 },
    );
  });

  test('gives a new image every device pixel of the view inside the room of its handles, so it is drawn at 100% to the pixel, at every scale and size of a window', () => {
    for (const ratio of [1, 1.25, 1.5, 1.75, 2, 2.25]) {
      for (let device = 300; device < 4000; device += 1) {
        const reported = Math.fround(device / ratio);
        const view = viewSize({ width: reported, height: reported }, ratio);
        assert.strictEqual(Math.round(view.width * ratio), device);
        const size = blankSize(view, ratio);
        const room = Math.round(2 * canvasFrameRoom * ratio);
        assert.deepStrictEqual(size, {
          width: device - room,
          height: device - room,
        });
        const real = { width: size.width / ratio, height: size.height / ratio };
        const fitted = fittedSize(real, view);
        assert.ok(Math.abs(fitted.width - real.width) < 1e-6);
      }
    }
  });

  test('never makes a new image less than a pixel or past the limit of a canvas, and leaves out a part of a pixel at a scale its room is no whole pixels at', () => {
    assert.deepStrictEqual(blankSize({ width: 10, height: 20 }, 1), {
      width: 1,
      height: 1,
    });
    const maxSized = blankSize({ width: 99_999, height: 99_999 }, 1);
    assert.deepStrictEqual(
      maxSized,
      clampedBlankSize({ width: canvasSizeLimit, height: canvasSizeLimit }),
    );
    assert.ok(maxSized.width * maxSized.height <= maxBlankPixels);
    assert.notStrictEqual(
      paintToHostDecoder.decode({ type: 'sizeBlank', tab: 't1', ...maxSized }),
      undefined,
    );
    const wide8k = blankSize({ width: 7680, height: 4800 }, 1);
    assert.ok(wide8k.width * wide8k.height <= maxBlankPixels);
    assert.notStrictEqual(
      paintToHostDecoder.decode({ type: 'sizeBlank', tab: 't1', ...wide8k }),
      undefined,
    );
    assert.strictEqual(
      blankSize({ width: 1000 / 1.1, height: 500 }, 1.1).width,
      973,
    );
  });

  test('lays a frame on whole pixels of the screen, nearest to the edges of the image pixels an area touches, each side by the scale it is drawn at', () => {
    const size = { width: 300, height: 200 };
    const area = { left: 10, top: 20, width: 31, height: 41 };
    assert.deepStrictEqual(framedArea(area, size, size, 1), area);
    assert.deepStrictEqual(
      framedArea({ left: 8.5, top: 8.5, width: 43, height: 3 }, size, size, 1),
      { left: 8, top: 8, width: 44, height: 4 },
    );
    assert.deepStrictEqual(
      framedArea(area, size, { width: 100, height: 100 }, 1),
      { left: 3, top: 10, width: 11, height: 21 },
    );
    assert.deepStrictEqual(
      framedArea(area, size, { width: 240, height: 160 }, 1.25),
      {
        left: 8,
        top: 16,
        width: 31 / 1.25,
        height: 41 / 1.25,
      },
    );
    assert.deepStrictEqual(
      framedArea({ left: -20, top: 0, width: 320, height: 200 }, size, size, 1),
      { left: -20, top: 0, width: 320, height: 200 },
    );
    assert.strictEqual(
      framedArea({ ...area, width: 1 }, size, { width: 30, height: 20 }, 1)
        .width,
      1,
    );
  });
});
