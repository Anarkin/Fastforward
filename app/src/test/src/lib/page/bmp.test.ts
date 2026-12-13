import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { encodeBmp } from '../../../../lib/page/bmp';

suite('BMP encoder', () => {
  test('encodes uncompressed 32-bit bottom-up BGRA bitmap', () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 10, 20, 30, 255,
    ]);
    const bmp = encodeBmp(2, 2, rgba);
    assert.strictEqual(bmp.byteLength, 54 + 16);
    assert.strictEqual(bmp[0], 0x42);
    assert.strictEqual(bmp[1], 0x4d);
    const view = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
    assert.strictEqual(view.getUint32(2, true), 54 + 16);
    assert.strictEqual(view.getUint32(10, true), 54);
    assert.strictEqual(view.getUint32(14, true), 40);
    assert.strictEqual(view.getInt32(18, true), 2);
    assert.strictEqual(view.getInt32(22, true), 2);
    assert.strictEqual(view.getUint16(26, true), 1);
    assert.strictEqual(view.getUint16(28, true), 32);
    assert.strictEqual(view.getUint32(30, true), 0);
    assert.strictEqual(view.getUint32(34, true), 16);
    assert.deepStrictEqual(
      [...bmp.subarray(54, 62)],
      [255, 0, 0, 255, 30, 20, 10, 255],
    );
    assert.deepStrictEqual(
      [...bmp.subarray(62, 70)],
      [0, 0, 255, 255, 0, 255, 0, 255],
    );
  });

  test('rejects invalid dimensions or short pixel buffers', () => {
    const rgba = new Uint8Array(16);
    assert.throws(() => encodeBmp(0, 2, rgba));
    assert.throws(() => encodeBmp(2, -1, rgba));
    assert.throws(() => encodeBmp(1.5, 2, rgba));
    assert.throws(() => encodeBmp(2, 2, new Uint8Array(15)));
  });

  test('writes the header that tells of its alpha once a pixel is seen through, as the plain one is read as opaque and a transparent picture came back black', () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 10, 20, 30, 0]);
    const bmp = encodeBmp(2, 1, rgba);
    const view = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
    assert.strictEqual(bmp.byteLength, 14 + 108 + 8);
    assert.strictEqual(view.getUint32(2, true), bmp.byteLength);
    assert.strictEqual(view.getUint32(10, true), 14 + 108);
    assert.strictEqual(view.getUint32(14, true), 108);
    assert.strictEqual(view.getUint32(30, true), 3);
    assert.deepStrictEqual(
      [54, 58, 62, 66].map((at) => view.getUint32(at, true)),
      [0x00ff0000, 0x0000ff00, 0x000000ff, 0xff000000],
    );
    assert.deepStrictEqual(
      [...bmp.subarray(14 + 108)],
      [0, 0, 255, 255, 30, 20, 10, 0],
    );
  });
});
