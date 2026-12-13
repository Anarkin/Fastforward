import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  imagePoint,
  imageZoomShown,
  scrolledToPoint,
  steppedImage,
} from '../../../../../components/viewer/page/imageZoom';

const percents = (from: number, by: 1 | -1) => {
  const seen: number[] = [];
  for (let scale = from; seen.length < 20;) {
    const next = steppedImage(scale, by);
    if (next === scale) {
      break;
    }
    seen.push(Math.round(next * 100));
    scale = next;
  }
  return seen;
};

const shown = (zoom: Parameters<typeof imageZoomShown>[0]) => {
  const { percent, canZoomOut, canZoomIn } = imageZoomShown(zoom);
  return [percent, canZoomOut, canZoomIn];
};

suite('Image zoom', () => {
  test('steps an image through the percents of its real size, only whole multiples of it above 100%, so its pixels stay even and sharp, as 150% smoothed them', () => {
    assert.deepStrictEqual(
      percents(0.1, 1),
      [25, 33, 50, 67, 75, 100, 200, 300, 400, 600, 800, 1200, 1600],
    );
    assert.deepStrictEqual(
      percents(16, -1),
      [1200, 800, 600, 400, 300, 200, 100, 75, 67, 50, 33, 25, 10],
    );
  });

  test('steps an image fitted to the viewer to the step next to the size it is drawn at, and one a rounding off a step on to the next', () => {
    assert.strictEqual(steppedImage(0.37, 1), 0.5);
    assert.strictEqual(steppedImage(0.37, -1), 1 / 3);
    assert.strictEqual(steppedImage(0.9999, 1), 2);
    assert.strictEqual(steppedImage(1.0001, -1), 0.75);
    assert.strictEqual(steppedImage(0.37, 3), 0.75);
    assert.strictEqual(steppedImage(0.04, 1), 0.1);
    assert.strictEqual(steppedImage(0.04, -1), 0.04);
  });

  test('shows the percent an image is drawn at, fitted or zoomed, and whether it can be zoomed further, neither way until it is drawn', () => {
    assert.deepStrictEqual(shown(undefined), [100, false, false]);
    assert.deepStrictEqual(shown({ shown: 0.371 }), [37, true, true]);
    assert.deepStrictEqual(shown({ shown: 0.371, scale: 2 }), [
      200,
      true,
      true,
    ]);
    assert.deepStrictEqual(shown({ shown: 16, scale: 16 }), [
      1600,
      true,
      false,
    ]);
    assert.deepStrictEqual(shown({ shown: 0.04 }), [4, false, true]);
  });

  test('keeps the point of the image under the pointer there as its size changes, the nearest point of it for a pointer beside it, and the middle of the view for none', () => {
    const view = { left: 0, top: 0, width: 800, height: 600 };
    const before = { left: 100, top: 50, width: 200, height: 100 };
    const after = { left: 0, top: 0, width: 400, height: 200 };
    const at = imagePoint(before, view, { clientX: 150, clientY: 100 });
    assert.deepStrictEqual(at, { across: 0.25, down: 0.5, x: 150, y: 100 });
    assert.deepStrictEqual(scrolledToPoint(after, at), { left: -50, top: 0 });
    assert.deepStrictEqual(
      imagePoint(before, view, { clientX: 20, clientY: 400 }),
      { across: 0, down: 1, x: 20, y: 400 },
    );
    assert.deepStrictEqual(imagePoint(before, view), {
      across: 1,
      down: 1,
      x: 400,
      y: 300,
    });
  });
});
