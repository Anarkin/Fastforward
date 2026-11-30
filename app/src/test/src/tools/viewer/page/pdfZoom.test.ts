import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { pdfZoomShown } from '../../../../../tools/viewer/page/pdfZoom';

const shownAt = (scale: number | undefined) => {
  const { percent, canZoomOut, canZoomIn } = pdfZoomShown(
    scale === undefined ? undefined : { scale, fitted: false },
  );
  return [percent, canZoomOut, canZoomIn];
};

suite('PDF zoom', () => {
  test('shows the scale PDF.js draws a PDF at in percent, and zooms no further than it can, nor before it is shown', () => {
    assert.deepStrictEqual(shownAt(undefined), [100, false, false]);
    assert.deepStrictEqual(shownAt(1.254), [125, true, true]);
    assert.deepStrictEqual(shownAt(0.1), [10, false, true]);
    assert.deepStrictEqual(shownAt(10), [1000, true, true]);
    assert.deepStrictEqual(shownAt(25), [2500, true, false]);
  });
});
