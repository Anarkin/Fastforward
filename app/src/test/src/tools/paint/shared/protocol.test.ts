import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { maxImageSize } from '../../../../../lib/shared/images';
import type { BoxObject } from '../../../../../tools/paint/shared/objects';
import { paintToHostDecoder } from '../../../../../tools/paint/shared/protocol';

const box: BoxObject = {
  id: 'b1',
  type: 'box',
  color: '#ff0000',
  borderWidth: 3,
  x: 10,
  y: 12,
  width: 80,
  height: 40,
  text: 'Note',
  font: 'sans',
  fontSizeEm: 2,
};

suite('Paint IPC protocol decoder', () => {
  test('accepts valid Paint messages and rejects malformed payloads or empty/oversized image buffers', () => {
    assert.deepStrictEqual(
      paintToHostDecoder.decode({ type: 'saveToFolder', tab: 't1' }),
      { type: 'saveToFolder', tab: 't1' },
    );
    const png = new Uint8Array([137, 80, 78, 71]);
    assert.deepStrictEqual(
      paintToHostDecoder.decode({ type: 'copyImage', tab: 't1', png }),
      { type: 'copyImage', tab: 't1', png },
    );
    assert.deepStrictEqual(
      paintToHostDecoder.decode({
        type: 'syncObjects',
        tab: 't1',
        objects: [box],
        revision: 2,
      }),
      { type: 'syncObjects', tab: 't1', objects: [box], revision: 2 },
    );
    assert.deepStrictEqual(
      paintToHostDecoder.decode({
        type: 'save',
        tab: 't1',
        bytes: png,
        revision: 2,
      }),
      { type: 'save', tab: 't1', bytes: png, revision: 2 },
    );
    assert.deepStrictEqual(
      paintToHostDecoder.decode({
        type: 'rendered',
        tab: 't1',
        requestId: 'r1',
        bytes: png,
      }),
      { type: 'rendered', tab: 't1', requestId: 'r1', bytes: png },
    );
    assert.strictEqual(
      paintToHostDecoder.decode({
        type: 'copyImage',
        tab: 't1',
        png: new Uint8Array(0),
      }),
      undefined,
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
      paintToHostDecoder.decode({
        type: 'syncObjects',
        tab: 't1',
        objects: [{ ...box, color: '#112233' }],
        revision: 1,
      }),
      undefined,
    );
    assert.strictEqual(
      paintToHostDecoder.decode({ type: 'setRealSize', realSize: 'yes' }),
      undefined,
    );
    const validPrefs = {
      tool: 'text' as const,
      pencil: { color: '#ff0000', strokeWidth: 3 },
      text: { color: '#00ff00', font: 'mono' as const, fontSizeEm: 4 },
      rectangle: { color: '#0000ff', strokeWidth: 6 },
    };
    assert.deepStrictEqual(
      paintToHostDecoder.decode({ type: 'setPrefs', prefs: validPrefs }),
      { type: 'setPrefs', prefs: validPrefs },
    );
    assert.strictEqual(
      paintToHostDecoder.decode({
        type: 'setPrefs',
        prefs: { ...validPrefs, pencil: { color: '#123456', strokeWidth: 3 } },
      }),
      undefined,
    );
  });
});
