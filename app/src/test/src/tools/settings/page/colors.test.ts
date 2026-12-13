import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { Setting } from '../../../../../tools/settings/shared/protocol';
import { drawnColor } from '../../../../../tools/settings/page/colors';

const color = (path: string, value: string): Setting => ({
  path,
  shape: { kind: 'color' },
  value,
  usual: value,
});

const settings = [
  color('colors.light.focus', '#06c'),
  color('colors.dark.focus', '#39f'),
  color('colors.dark.cursor', 'var(--color-focus)'),
  color('colors.dark.loop', 'var(--color-loop)'),
];

const drawn = (value: string, path: string) =>
  drawnColor(value, path, settings);

suite('Colors of the settings page', () => {
  test('draws a color that names another by the one of its own theme, not by the theme shown', () => {
    assert.strictEqual(drawn('#111', 'colors.light.border'), '#111');
    assert.strictEqual(
      drawn('var(--color-focus)', 'colors.light.cursor'),
      '#06c',
    );
    assert.strictEqual(
      drawn('var(--color-cursor)', 'tools.terminal.colors.dark.normal-red'),
      '#39f',
    );
  });

  test('draws none for a name that leads nowhere or back to itself, nor for a blank one', () => {
    assert.deepStrictEqual(
      ['var(--color-gone)', 'var(--color-loop)', ' '].map((value) =>
        drawnColor(value, 'colors.dark.link', settings),
      ),
      [undefined, undefined, undefined],
    );
  });
});
