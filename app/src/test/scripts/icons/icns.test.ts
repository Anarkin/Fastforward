import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { entriesOfIcns, icnsOf } from '../../../../scripts/icons/icns.mts';

suite('ICNS', () => {
  test('heads the file and each entry with its type and its length in big-endian bytes, as macOS reads them, and gives the entries back as they were given', () => {
    const entries = [
      { type: 'icp4', png: Uint8Array.of(1, 2, 3) },
      { type: 'ic10', png: Uint8Array.of(4) },
    ];
    const icns = icnsOf(entries);
    const view = new DataView(icns.buffer, icns.byteOffset, icns.byteLength);
    assert.strictEqual(new TextDecoder().decode(icns.subarray(0, 4)), 'icns');
    assert.strictEqual(view.getUint32(4), icns.byteLength);
    assert.strictEqual(new TextDecoder().decode(icns.subarray(8, 12)), 'icp4');
    assert.strictEqual(view.getUint32(12), 8 + 3);
    assert.deepStrictEqual(entriesOfIcns(icns), entries);
  });
});
