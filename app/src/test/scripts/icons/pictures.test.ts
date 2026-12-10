import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  discPicture,
  platePicture,
} from '../../../../scripts/icons/pictures.mts';
import { rasterized } from '../../../../scripts/icons/raster.mts';
import {
  appIconDrawing,
  appIconGradients,
  appIconGradientSampler,
} from '../../../shell/page/appIconDrawing';

function pixelsOf(rgba: Uint8Array, size: number) {
  return Array.from({ length: size * size }, (_, index) => ({
    x: index % size,
    y: Math.floor(index / size),
    rgba: [...rgba.subarray(index * 4, index * 4 + 4)],
  }));
}

function roundedRgb(rgb: readonly number[] | undefined): readonly number[] {
  assert.ok(rgb);
  return rgb.map(Math.round);
}

suite('Icon pictures', () => {
  test('colors the pixels along the rim of the disc below the folder only with the yellow of its front, as the sky drawn under the whole disc showed through them as a dark ring', () => {
    const size = 48;
    const drawing = appIconDrawing(size);
    const front = appIconGradientSampler(appIconGradients(drawing).front);
    const rim = pixelsOf(rasterized(discPicture(size), size), size).filter(
      ({ y, rgba: [, , , alpha = 0] }) =>
        y >= drawing.frontTop && alpha > 0 && alpha < 255,
    );
    assert.ok(rim.length > 0);
    assert.deepStrictEqual(
      rim.filter(({ y, rgba }) => {
        const start = front(y);
        const end = front(y + 1);
        return [0, 1, 2].some(
          (channel) =>
            (rgba[channel] ?? 0) <
              Math.floor(Math.min(start[channel] ?? 0, end[channel] ?? 0)) -
                1 ||
            (rgba[channel] ?? 0) >
              Math.ceil(Math.max(start[channel] ?? 0, end[channel] ?? 0)) + 1,
        );
      }),
      [],
    );
  });

  test('samples the exact gradient stops across sky, folder back, crease shadow and lit front rim', () => {
    const size = 480;
    const drawing = appIconDrawing(size);
    const picture = discPicture(size);
    assert.deepStrictEqual(roundedRgb(picture(240, 20)), [0x1f, 0x70, 0xe1]);
    assert.deepStrictEqual(
      roundedRgb(picture(240, drawing.backTop * 0.27)),
      [0x1f, 0x70, 0xe1],
    );
    assert.deepStrictEqual(
      roundedRgb(picture(320, drawing.backTop - 0.001)),
      [0x0b, 0x3e, 0x9e],
    );
    assert.deepStrictEqual(
      roundedRgb(picture(120, drawing.tabTop)),
      [0xe6, 0x8e, 0x08],
    );
    assert.deepStrictEqual(
      roundedRgb(
        picture(
          240,
          drawing.tabTop + (drawing.frontTop - drawing.tabTop) * 0.72,
        ),
      ),
      [0xda, 0x7d, 0x06],
    );
    assert.deepStrictEqual(
      roundedRgb(picture(240, drawing.frontTop - 0.001)),
      [0xb7, 0x62, 0x05],
    );
    assert.deepStrictEqual(
      roundedRgb(picture(240, drawing.frontTop)),
      [0xff, 0xe6, 0x7d],
    );
    assert.deepStrictEqual(
      roundedRgb(
        picture(240, drawing.frontTop + (size - drawing.frontTop) * 0.08),
      ),
      [0xff, 0xd5, 0x33],
    );
    assert.deepStrictEqual(
      roundedRgb(picture(240, size - 0.001)),
      [0xf1, 0xb9, 0x27],
    );
  });

  test('draws the disc of the macOS icon on a white plate with a margin around it, its corners left clear', () => {
    const picture = platePicture(1024);
    assert.deepStrictEqual(
      [
        picture(50, 512),
        picture(110, 110),
        picture(150, 512),
        picture(512, 900),
      ],
      [undefined, undefined, [255, 255, 255], [255, 255, 255]],
    );
    assert.notDeepStrictEqual(picture(512, 512), [255, 255, 255]);
  });
});
