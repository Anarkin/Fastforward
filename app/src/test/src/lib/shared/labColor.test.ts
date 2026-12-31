import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  hexOf,
  parsedColor,
  tryParsedColor,
} from '../../../../lib/shared/cssColor';

const rounded = (css: string) =>
  parsedColor(css).map((value, at) => (at === 3 ? value : Math.round(value)));

suite('Colors of the Lab spaces', () => {
  test('reads them as the browser draws them, as it gives back a computed one as it is written and a background set so was drawn black under dark text', () => {
    for (const [css, expected] of [
      ['oklch(1 0 0)', [255, 255, 255, 1]],
      ['oklch(0 0 0)', [0, 0, 0, 1]],
      ['oklch(0.627955 0.257683 29.2339)', [255, 0, 0, 1]],
      ['oklab(0.86644 -0.233888 0.179498)', [0, 255, 0, 1]],
      ['oklab(0.452014 -0.032457 -0.311528 / 0.5)', [0, 0, 255, 0.5]],
      ['lab(54.2917 80.8125 69.8851)', [255, 0, 0, 1]],
      ['lab(100 0 0)', [255, 255, 255, 1]],
      ['lch(54.2917 106.839 40.8526)', [255, 0, 0, 1]],
      ['lch(29.5683 131.207 301.364 / 25%)', [0, 0, 255, 0.25]],
      ['oklch(62.7955% 64.42075% 29.2339deg)', [255, 0, 0, 1]],
      ['oklch(0.5 none none)', [99, 99, 99, 1]],
    ] as const) {
      const color = rounded(css);
      assert.ok(
        color.every((value, at) => Math.abs(value - expected[at]) <= 1),
        `${css} is ${color.join(', ')}`,
      );
    }
  });

  test('reads none that is not whole', () => {
    for (const css of ['oklch(1 0)', 'lab(a b c)', 'oklab(1 0 0 0)']) {
      assert.strictEqual(tryParsedColor(css), undefined, css);
    }
  });

  test('clamps out-of-gamut RGB and sRGB channels to valid hex bytes', () => {
    assert.deepStrictEqual(
      parsedColor('color(srgb 1.15 -0.05 0)'),
      [255, 0, 0, 1],
    );
    assert.strictEqual(
      hexOf(parsedColor('color(srgb 1.15 -0.05 0)')),
      '#ff0000',
    );
    assert.strictEqual(hexOf(parsedColor('rgb(300 -10 128)')), '#ff0080');
    assert.strictEqual(hexOf([260, -5, 16, 1]), '#ff0010');
  });
});
