import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test, vi } from 'vitest';
import {
  blendConstantOf,
  cssOf,
  filled,
  over,
  packedInkOf,
  packedOf,
  parsedColor,
} from '../../../../../components/cells/page/cellColors';
import { tintedGround } from '../../../../../components/cells/page/cellLook';

suite('Colors of the cells', () => {
  test('reads a color as the browser writes it out, with or without its share, and a mix of colors by its parts of one', () => {
    assert.deepStrictEqual(parsedColor('rgb(17, 34, 51)'), [17, 34, 51, 1]);
    assert.deepStrictEqual(
      parsedColor('rgba(255, 204, 0, 0.2)'),
      [255, 204, 0, 0.2],
    );
    assert.deepStrictEqual(
      parsedColor('color(srgb 1 0.8 0 / 0.45)'),
      [255, 204, 0, 0.45],
    );
  });

  test('lays a see-through color over an opaque ground as the whole levels the screen shows, so a dot is the color the browser draws it', () => {
    assert.deepStrictEqual(
      over([17, 17, 17, 1], [221, 221, 221, 0.45]),
      [109, 109, 109, 1],
    );
    assert.deepStrictEqual(
      over([17, 17, 17, 1], [255, 204, 0, 1]),
      [255, 204, 0, 1],
    );
  });

  test('fills a ground with a see-through color as the GPU of the browser fills one, which takes the color as bytes with its share worked in before it blends, so a tint of a line is the level the browser draws it, a level off what blending the unrounded color gives', () => {
    assert.deepStrictEqual(
      filled([255, 255, 255, 1], [170, 0, 0, 0.08]),
      [249, 235, 235, 1],
    );
    assert.deepStrictEqual(
      filled([249, 235, 235, 1], [170, 0, 0, 0.2]),
      [233, 188, 188, 1],
    );
    assert.deepStrictEqual(
      filled([17, 17, 17, 1], [255, 204, 0, 1]),
      [255, 204, 0, 1],
    );
  });

  test('reads the parts of a color the browser writes in a space of its own, not the digits of the name of the space, as the 3 of display-p3 was taken for red', () => {
    assert.deepStrictEqual(
      parsedColor('color(display-p3 1 0 0)'),
      [255, 0, 0, 1],
    );
    assert.deepStrictEqual(
      parsedColor('color(display-p3 0 0.5 1 / 0.25)'),
      [0, 127.5, 255, 0.25],
    );
  });

  test('packs each part of a color as a whole byte, so one out of range stays in its own byte rather than spilling into the next', () => {
    assert.strictEqual(
      packedOf([300, -5, 127.6, 1]),
      packedOf([255, 0, 127, 1]),
    );
  });

  test('writes a color for a canvas and packs it as the bytes of a pixel, red first', () => {
    assert.strictEqual(cssOf([1, 2, 3, 1]), 'rgb(1 2 3)');
    assert.strictEqual(packedOf([1, 2, 3, 1]), 0xff030201);
  });

  test('packs effective opaque ink over ground and unpacks it to a WebGPU blend constant', () => {
    assert.strictEqual(
      packedInkOf('rgb(85, 153, 204)', [17, 17, 17, 1]),
      packedOf([85, 153, 204, 1]),
    );
    assert.strictEqual(
      packedInkOf('rgba(221, 221, 221, 0.45)', [17, 17, 17, 1]),
      packedOf([109, 109, 109, 1]),
    );
    assert.strictEqual(packedInkOf('not-a-color', [17, 17, 17, 1]), 0);
    assert.deepStrictEqual(blendConstantOf(packedOf([85, 153, 204, 1])), {
      r: 85 / 255,
      g: 153 / 255,
      b: 204 / 255,
      a: 1,
    });
  });

  test('parses hex, hsl, transparent, percentage rgb, and gradient direction prefixes cleanly', () => {
    assert.deepStrictEqual(parsedColor('transparent'), [0, 0, 0, 0]);
    assert.deepStrictEqual(parsedColor('#f80'), [255, 136, 0, 1]);
    assert.deepStrictEqual(parsedColor('#ff880080'), [255, 136, 0, 128 / 255]);
    assert.deepStrictEqual(parsedColor('hsl(120, 100%, 50%)'), [0, 255, 0, 1]);
    assert.deepStrictEqual(
      parsedColor('hsla(240 100% 50% / 50%)'),
      [0, 0, 255, 0.5],
    );
    assert.deepStrictEqual(
      parsedColor('rgb(100% 0% 50% / 50%)'),
      [255, 0, 127.5, 0.5],
    );

    const { window } = new JSDOM('<!doctype html><div></div>');
    const style = window.document.createElement('div').style;
    Reflect.set(style, 'backgroundColor', 'transparent');
    Reflect.set(
      style,
      'backgroundImage',
      'linear-gradient(to right, #ff000080, #ff000080), linear-gradient(90deg, hsl(0 0% 100% / 50%), hsl(0 0% 100% / 50%))',
    );
    const under = [0, 0, 0, 1] as const;
    assert.deepStrictEqual(
      tintedGround(style, under),
      filled(filled(under, [255, 255, 255, 0.5]), [255, 0, 0, 128 / 255]),
    );

    window.document.documentElement.style.color = 'rgb(255, 0, 0)';
    vi.stubGlobal('document', window.document);
    vi.stubGlobal('getComputedStyle', window.getComputedStyle.bind(window));
    try {
      const plusAngle = window.document.createElement('div').style;
      Reflect.set(plusAngle, 'backgroundColor', 'transparent');
      Reflect.set(
        plusAngle,
        'backgroundImage',
        'linear-gradient(+90deg, rebeccapurple, white)',
      );
      assert.deepStrictEqual(
        tintedGround(plusAngle, [0, 0, 0, 1]),
        [102, 51, 153, 1],
      );

      const invalid = window.document.createElement('div').style;
      Reflect.set(invalid, 'backgroundColor', 'transparent');
      Reflect.set(
        invalid,
        'backgroundImage',
        'linear-gradient(not-a-real-color, white)',
      );
      assert.deepStrictEqual(
        tintedGround(invalid, [10, 20, 30, 1]),
        [10, 20, 30, 1],
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
