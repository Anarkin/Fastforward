import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { matchesImageFormat } from '../../../../lib/main/imageFormat';

suite('Image format signatures', () => {
  test('accepts valid PNG, JPEG, WebP, and BMP signatures', () => {
    assert.strictEqual(
      matchesImageFormat(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        'image/png',
      ),
      true,
    );
    assert.strictEqual(
      matchesImageFormat(
        new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
        'image/jpeg',
      ),
      true,
    );
    assert.strictEqual(
      matchesImageFormat(
        new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42,
          0x50,
        ]),
        'image/webp',
      ),
      true,
    );
    const bmp = new Uint8Array(26);
    bmp[0] = 0x42;
    bmp[1] = 0x4d;
    assert.strictEqual(matchesImageFormat(bmp, 'image/bmp'), true);
  });

  test('rejects mismatched, truncated, empty, and unknown formats', () => {
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    assert.strictEqual(
      matchesImageFormat(new Uint8Array(0), 'image/jpeg'),
      false,
    );
    assert.strictEqual(matchesImageFormat(png, 'image/jpeg'), false);
    assert.strictEqual(matchesImageFormat(jpeg, 'image/png'), false);
    assert.strictEqual(
      matchesImageFormat(png.subarray(0, 7), 'image/png'),
      false,
    );
    assert.strictEqual(
      matchesImageFormat(jpeg.subarray(0, 2), 'image/jpeg'),
      false,
    );
    assert.strictEqual(
      matchesImageFormat(new Uint8Array([0x42, 0x4d, 0x00]), 'image/bmp'),
      false,
    );
    const shortBmp = new Uint8Array(25);
    shortBmp[0] = 0x42;
    shortBmp[1] = 0x4d;
    assert.strictEqual(matchesImageFormat(shortBmp, 'image/bmp'), false);
    assert.strictEqual(
      matchesImageFormat(
        new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42,
        ]),
        'image/webp',
      ),
      false,
    );
    assert.strictEqual(
      matchesImageFormat(
        new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56,
          0x45,
        ]),
        'image/webp',
      ),
      false,
    );
    assert.strictEqual(matchesImageFormat(jpeg, 'image/gif'), false);
  });
});
