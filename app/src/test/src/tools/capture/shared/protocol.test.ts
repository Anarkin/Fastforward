import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  maxVideoChunkBytes,
  overlayToHostDecoder,
} from '../../../../../tools/capture/shared/protocol';

suite('Capture overlay IPC protocol decoder', () => {
  test('accepts valid overlay messages and rejects malformed boxes, extensions, oversized chunks, and overly long reasons', () => {
    assert.deepStrictEqual(overlayToHostDecoder.decode({ type: 'ready' }), {
      type: 'ready',
    });
    assert.deepStrictEqual(
      overlayToHostDecoder.decode({
        type: 'chooseImage',
        target: 'clipboard',
        rect: { left: 10, top: 20, width: 100, height: 80 },
        viewport: { width: 1920, height: 1080 },
      }),
      {
        type: 'chooseImage',
        target: 'clipboard',
        rect: { left: 10, top: 20, width: 100, height: 80 },
        viewport: { width: 1920, height: 1080 },
      },
    );
    assert.strictEqual(
      overlayToHostDecoder.decode({
        type: 'chooseImage',
        target: 'disk',
        rect: { left: 0, top: 0, width: 10, height: 10 },
        viewport: { width: 100, height: 100 },
      }),
      undefined,
    );
    assert.strictEqual(
      overlayToHostDecoder.decode({
        type: 'startVideo',
        rect: { left: -1, top: 0, width: 10, height: 10 },
      }),
      undefined,
    );
    assert.strictEqual(
      overlayToHostDecoder.decode({
        type: 'videoDone',
        extension: 'mkv',
      }),
      undefined,
    );
    assert.strictEqual(
      overlayToHostDecoder.decode({
        type: 'videoFailed',
        reason: 'x'.repeat(1025),
      }),
      undefined,
    );
    const small = new Uint8Array([1, 2, 3]);
    assert.deepStrictEqual(
      overlayToHostDecoder.decode({ type: 'videoChunk', bytes: small }),
      { type: 'videoChunk', bytes: small },
    );
    assert.strictEqual(
      overlayToHostDecoder.decode({
        type: 'videoChunk',
        bytes: new Uint8Array(maxVideoChunkBytes + 1),
      }),
      undefined,
    );
    const backing = new ArrayBuffer(1024);
    const subview = new Uint8Array(backing, 16, 3);
    subview.set([7, 8, 9]);
    const compacted = overlayToHostDecoder.decode({
      type: 'videoChunk',
      bytes: subview,
    });
    assert.ok(compacted !== undefined && compacted.type === 'videoChunk');
    assert.deepStrictEqual([...compacted.bytes], [7, 8, 9]);
    assert.strictEqual(compacted.bytes.buffer.byteLength, 3);
  });
});
