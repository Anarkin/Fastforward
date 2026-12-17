import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { maxImageSize } from '../../../../../lib/shared/images';
import type {
  BoxObject,
  FillObject,
} from '../../../../../tools/paint/shared/objects';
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
      fill: { color: '#00ffff' },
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

  test('takes the size of a new image in whole pixels, no larger than a canvas may be resized to', () => {
    const message = { type: 'sizeBlank', tab: 't1', width: 801, height: 8192 };
    assert.deepStrictEqual(paintToHostDecoder.decode(message), message);
    for (const wrong of [{ width: 0 }, { width: 80.5 }, { height: 8193 }]) {
      assert.strictEqual(
        paintToHostDecoder.decode({ ...message, ...wrong }),
        undefined,
      );
    }
  });

  test('takes the area a canvas was resized to and the runs of a fill with the objects, and refuses an area of no whole size or of a background that is no plain color', () => {
    const canvas = {
      x: -4,
      y: 12,
      width: 300,
      height: 200,
      background: '#111111',
    };
    const fill: FillObject = {
      id: 'f1',
      type: 'fill',
      color: '#ffff00',
      x: 2,
      y: 3,
      width: 4,
      height: 5,
      runs: new Uint8Array([20, 255]),
    };
    const sync = {
      type: 'syncObjects',
      tab: 't1',
      objects: [fill],
      canvas,
      revision: 3,
    };
    assert.deepStrictEqual(paintToHostDecoder.decode(sync), sync);
    for (const wrong of [
      { ...canvas, width: 0 },
      { ...canvas, height: 10.5 },
      { ...canvas, width: 1_000_000 },
      { ...canvas, background: 'url(https://example.com)' },
    ]) {
      assert.strictEqual(
        paintToHostDecoder.decode({ ...sync, canvas: wrong }),
        undefined,
      );
    }
    assert.strictEqual(
      paintToHostDecoder.decode({
        ...sync,
        objects: [{ ...fill, runs: [20, 255] }],
      }),
      undefined,
    );
    const oversized = new ArrayBuffer(4096);
    new Uint8Array(oversized).set([20, 255], 32);
    const subRuns = new Uint8Array(oversized, 32, 2);
    const decodedFill = paintToHostDecoder.decode({
      ...sync,
      objects: [{ ...fill, runs: subRuns }],
    });
    assert.strictEqual(decodedFill?.type, 'syncObjects');
    const firstObject = decodedFill?.objects[0];
    assert.strictEqual(firstObject?.type, 'fill');
    assert.strictEqual(firstObject.runs.buffer.byteLength, 2);
    assert.deepStrictEqual(firstObject.runs, new Uint8Array([20, 255]));
    const subBytes = new Uint8Array(oversized, 32, 2);
    const decodedCopy = paintToHostDecoder.decode({
      type: 'copyImage',
      tab: 't1',
      png: subBytes,
    });
    assert.strictEqual(decodedCopy?.type, 'copyImage');
    assert.strictEqual(decodedCopy?.png?.buffer.byteLength, 2);
  });
});
