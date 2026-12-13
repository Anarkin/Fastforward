import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  hexPairs,
  wholeByteText,
} from '../../../../../components/viewer/main/wholeBytes';
import { byteText } from '../../../../../components/viewer/shared/byteText';

suite('Bytes written as text', () => {
  test('writes every byte as a pair of hex digits with a space between, and as its character or the sign of one that draws nothing', () => {
    const every = Buffer.from(Array.from({ length: 256 }, (_, byte) => byte));
    assert.strictEqual(
      hexPairs(every),
      [...every]
        .map((byte) => byte.toString(16).toUpperCase().padStart(2, '0'))
        .join(' '),
    );
    assert.strictEqual(wholeByteText(every), byteText(every));
    assert.strictEqual(
      byteText(every),
      [...every]
        .map((byte) =>
          byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '¤',
        )
        .join(''),
    );
    assert.deepStrictEqual(
      [hexPairs(Buffer.alloc(0)), hexPairs(Buffer.from('M')), byteText([])],
      ['', '4D', ''],
    );
  });
});
