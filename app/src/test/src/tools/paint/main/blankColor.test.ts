import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { blankColorOf } from '../../../../../tools/paint/main/blankColor';
import { defaultSettings } from '../../../../helpers/fixtures';

const inDark = (color: string) =>
  blankColorOf(
    {
      light: { 'panel-background': '#fff' },
      dark: { 'panel-background': color },
    },
    true,
  );

suite('Color of a new image', () => {
  test('is the ground the theme shown draws its content on, white in the light one by default', () => {
    const { colors } = defaultSettings();
    assert.deepStrictEqual(blankColorOf(colors, false), [255, 255, 255, 1]);
    assert.deepStrictEqual(blankColorOf(colors, true), [17, 17, 17, 1]);
    assert.deepStrictEqual(
      blankColorOf(
        {
          light: { 'panel-background': 'rgb(250, 240, 230)' },
          dark: { 'panel-background': 'hsl(240 100% 50%)' },
        },
        true,
      ),
      [0, 0, 255, 1],
    );
  });

  test('is rounded to whole levels as the page draws the color, rather than cut off, which left a seam with the area added by a resize', () => {
    assert.deepStrictEqual(inDark('hsl(220 13% 18%)'), [40, 44, 52, 1]);
    assert.deepStrictEqual(inDark('hsl(0 0% 50%)'), [128, 128, 128, 1]);
    assert.deepStrictEqual(inDark('rgb(110% 0% -5%)'), [255, 0, 0, 1]);
  });

  test('is plain white or black when the setting names a color only a page can work out, or one seen through', () => {
    const colors = {
      light: { 'panel-background': 'var(--color-background)' },
      dark: { 'panel-background': '#11111180' },
    };
    assert.deepStrictEqual(blankColorOf(colors, false), [255, 255, 255, 1]);
    assert.deepStrictEqual(blankColorOf(colors, true), [0, 0, 0, 1]);
  });
});
