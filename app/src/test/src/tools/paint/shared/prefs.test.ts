import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  defaultPaintPrefs,
  paintPrefsSchema,
  readPaintPrefs,
  samePaintPrefs,
  type PaintPrefs,
} from '../../../../../tools/paint/shared/prefs';

const customPrefs: PaintPrefs = {
  tool: 'fill',
  text: { color: '#0000ff', font: 'mono', fontSizeEm: 4 },
  pencil: { color: '#00ff00', strokeWidth: 5 },
  rectangle: { color: '#ffff00', strokeWidth: 9 },
  fill: { color: '#00ffff' },
};

suite('Paint tool preferences schema', () => {
  test('round-trips valid preferences, normalizes hex case, and falls back field-by-field on partial or invalid state', () => {
    assert.deepStrictEqual(paintPrefsSchema.decode(customPrefs), customPrefs);
    assert.strictEqual(samePaintPrefs(customPrefs, { ...customPrefs }), true);
    assert.strictEqual(samePaintPrefs(customPrefs, defaultPaintPrefs), false);
    assert.strictEqual(
      samePaintPrefs(customPrefs, {
        ...customPrefs,
        fill: { color: '#ff0000' },
      }),
      false,
    );

    assert.deepStrictEqual(readPaintPrefs(undefined), defaultPaintPrefs);
    assert.deepStrictEqual(readPaintPrefs('invalid'), defaultPaintPrefs);

    const partial = readPaintPrefs({
      tool: 'pencil',
      pencil: { color: '#00FF00', strokeWidth: 999 },
      text: { color: '#badhex', font: 'mono', fontSizeEm: 6 },
      rectangle: null,
    });
    assert.deepStrictEqual(partial, {
      tool: 'pencil',
      pencil: {
        color: '#00ff00',
        strokeWidth: defaultPaintPrefs.pencil.strokeWidth,
      },
      text: {
        color: defaultPaintPrefs.text.color,
        font: 'mono',
        fontSizeEm: 6,
      },
      rectangle: defaultPaintPrefs.rectangle,
      fill: defaultPaintPrefs.fill,
    });
  });

  test('keeps the preferences saved before the Fill tool was there, adding the default color of a fill', () => {
    const { fill: _fill, ...saved } = customPrefs;
    assert.deepStrictEqual(readPaintPrefs(saved), {
      ...customPrefs,
      fill: defaultPaintPrefs.fill,
    });
  });
});
