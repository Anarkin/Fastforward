import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { maxImageSize } from '../../../../../lib/shared/images';
import { paintToHostDecoder } from '../../../../../tools/paint/shared/protocol';

suite('Paint IPC protocol decoder', () => {
  test('accepts valid Paint messages and rejects malformed payloads or oversized clipboard PNG buffers', () => {
    assert.deepStrictEqual(
      paintToHostDecoder.decode({ type: 'saveToFolder', tab: 't1' }),
      { type: 'saveToFolder', tab: 't1' },
    );
    const png = new Uint8Array([137, 80, 78, 71]);
    assert.deepStrictEqual(
      paintToHostDecoder.decode({ type: 'copyImage', tab: 't1', png }),
      { type: 'copyImage', tab: 't1', png },
    );
    assert.strictEqual(
      paintToHostDecoder.decode({
        type: 'copyImage',
        tab: 't1',
        png: new Uint8Array(maxImageSize + 1),
      }),
      undefined,
    );
    assert.strictEqual(
      paintToHostDecoder.decode({ type: 'setRealSize', realSize: 'yes' }),
      undefined,
    );
  });
});
