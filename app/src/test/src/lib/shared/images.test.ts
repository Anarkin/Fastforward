import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { imageType } from '../../../../lib/shared/images';

suite('Images', () => {
  test('knows the images Chromium shows by their extension, in any case', () => {
    assert.strictEqual(imageType('a/b.png'), 'image/png');
    assert.strictEqual(imageType('photo.JPG'), 'image/jpeg');
    assert.strictEqual(imageType('photo.jpeg'), 'image/jpeg');
    assert.strictEqual(imageType('favicon.ico'), 'image/x-icon');
    assert.strictEqual(imageType('vector.svg'), 'image/svg+xml');
    assert.strictEqual(imageType('C:\\dir\\photo.PNG'), 'image/png');
    for (const path of [
      'a.bin',
      'png',
      '.png',
      'a.png/b',
      'C:\\dir\\.png',
      'C:\\dir\\.svg',
      'a.constructor',
      'a.__proto__',
      'a.toString',
    ]) {
      assert.strictEqual(imageType(path), undefined, path);
    }
  });
});
