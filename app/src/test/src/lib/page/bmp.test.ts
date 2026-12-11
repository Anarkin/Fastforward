import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { encodeBmp } from '../../../../lib/page/bmp';

suite('BMP encoder', () => {
  test('encodes uncompressed 32-bit bottom-up BGRA bitmap', () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 10, 20, 30, 40,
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
      [255, 0, 0, 255, 30, 20, 10, 40],
    );
    assert.deepStrictEqual(
      [...bmp.subarray(62, 70)],
      [0, 0, 255, 255, 0, 255, 0, 128],
    );
  });

  test('rejects invalid dimensions or short pixel buffers', () => {
    const rgba = new Uint8Array(16);
    assert.throws(() => encodeBmp(0, 2, rgba));
    assert.throws(() => encodeBmp(2, -1, rgba));
    assert.throws(() => encodeBmp(1.5, 2, rgba));
    assert.throws(() => encodeBmp(2, 2, new Uint8Array(15)));
  });
});
