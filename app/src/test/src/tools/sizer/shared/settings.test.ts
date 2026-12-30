import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  normalizeSizePreset,
  parseSizeList,
  parseSizePreset,
} from '../../../../../tools/sizer/shared/settings';

suite('sizer settings', () => {
  test('parses valid WxH presets with ASCII or multiplication sign and trims whitespace', () => {
    assert.deepStrictEqual(parseSizePreset('1280x720'), {
      width: 1280,
      height: 720,
      raw: '1280x720',
    });
    assert.deepStrictEqual(parseSizePreset(' 1920 × 1080 '), {
      width: 1920,
      height: 1080,
      raw: '1920x1080',
    });
    assert.strictEqual(normalizeSizePreset('1440X900'), '1440x900');
  });

  test('rejects malformed or out-of-range size presets', () => {
    for (const invalid of [
      '',
      '1280',
      '1280x',
      '99x720',
      '1280x99',
      '16385x720',
      '1280x16385',
      '1280.5x720',
      'wide',
    ]) {
      assert.strictEqual(parseSizePreset(invalid), undefined, invalid);
    }
    assert.deepStrictEqual(
      parseSizeList(['800x600', 'bad', '1600×900']).map((each) => each.raw),
      ['800x600', '1600x900'],
    );
  });
});
