import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  appIconColors,
  appIconDrawing,
  appIconGradients,
  appIconGradientSampler,
} from '../../../../shell/page/appIconDrawing';

const renderedSizes = [
  16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 128, 256, 512, 604,
];

function edgesOf(size: number): readonly number[] {
  const { tabTop, backTop, frontTop } = appIconDrawing(size);
  return [tabTop, backTop, frontTop];
}

suite('App icon drawing', () => {
  test('puts the edges between the sky, the back of the folder and its front on whole pixels at every size it is rendered at, so no row of pixels blends two of them', () => {
    assert.deepStrictEqual(
      renderedSizes.filter((size) => !edgesOf(size).every(Number.isInteger)),
      [],
    );
  });

  test('moves no edge more than half a pixel from where the drawing puts it', () => {
    const drawn = appIconDrawing();
    const drawnEdges = edgesOf(drawn.size);
    assert.deepStrictEqual(
      renderedSizes.filter((size) =>
        edgesOf(size).some(
          (edge, index) =>
            Math.abs(edge - ((drawnEdges[index] ?? 0) * size) / drawn.size) >
            0.5,
        ),
      ),
      [],
    );
  });

  test('keeps the sky, the step of the tab, the back of the folder and its front at least a pixel tall in the 8 pixels the disc takes on the plate of the smallest macOS icon, so each still shows', () => {
    const [tabTop = 0, backTop = 0, frontTop = 0] = edgesOf(8);
    assert.deepStrictEqual(
      [tabTop, backTop - tabTop, frontTop - backTop, 8 - frontTop].filter(
        (height) => height < 1,
      ),
      [],
    );
  });

  test('spans each gradient across its own whole-pixel band and starts the sky at the opening sky color', () => {
    for (const size of renderedSizes) {
      const drawing = appIconDrawing(size);
      const { sky, back, front } = appIconGradients(drawing);
      assert.deepStrictEqual([sky.from, sky.to], [0, drawing.backTop]);
      assert.deepStrictEqual(
        [back.from, back.to],
        [drawing.tabTop, drawing.frontTop],
      );
      assert.deepStrictEqual(
        [front.from, front.to],
        [drawing.frontTop, drawing.size],
      );
      assert.strictEqual(sky.stops[0]?.color, appIconColors.sky);
      assert.strictEqual(sky.stops[1]?.color, appIconColors.sky);
      for (const gradient of [sky, back, front]) {
        assert.strictEqual(gradient.stops[0]?.offset, 0);
        assert.strictEqual(gradient.stops.at(-1)?.offset, 1);
      }
    }
  });

  test('clamps sampled gradient colors before the first stop and after the last stop instead of extrapolating', () => {
    const sample = appIconGradientSampler({
      from: 10,
      to: 110,
      stops: [
        { offset: 0.25, color: '#102030' },
        { offset: 0.75, color: '#506070' },
      ],
    });
    assert.deepStrictEqual(sample(0), [0x10, 0x20, 0x30]);
    assert.deepStrictEqual(sample(20), [0x10, 0x20, 0x30]);
    assert.deepStrictEqual(sample(60), [0x30, 0x40, 0x50]);
    assert.deepStrictEqual(sample(100), [0x50, 0x60, 0x70]);
    assert.deepStrictEqual(sample(200), [0x50, 0x60, 0x70]);
  });
});
