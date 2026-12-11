import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  isPaintFile,
  paintExtensions,
  paintImageType,
} from '../../../../lib/shared/paintFiles';

suite('Paint file formats', () => {
  test('accepts PNG, JPEG, WebP and BMP in any case and rejects SVG, ICO, GIF, AVIF and extensionless names', () => {
    assert.deepStrictEqual(paintExtensions, [
      'png',
      'jpg',
      'jpeg',
      'webp',
      'bmp',
    ]);
    for (const allowed of [
      'photo.png',
      'C:\\Photos\\CAT.JPG',
      '/tmp/pic.Jpeg',
      'banner.WEBP',
      'retro.bmp',
    ]) {
      assert.strictEqual(isPaintFile(allowed), true, allowed);
    }
    for (const rejected of [
      'logo.svg',
      'app.ico',
      'anim.gif',
      'modern.avif',
      'notes.txt',
      '.png',
      'folder.png/readme',
    ]) {
      assert.strictEqual(isPaintFile(rejected), false, rejected);
    }
    assert.strictEqual(paintImageType('a.JPG'), 'image/jpeg');
    assert.strictEqual(paintImageType('a.webp'), 'image/webp');
  });
});
