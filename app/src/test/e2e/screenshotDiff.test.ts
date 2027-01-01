import * as assert from 'node:assert';
import { crc32, deflateSync } from 'node:zlib';
import { suite, test } from 'vitest';
import type { Rgb } from './cursorPixels';
import { screenshotDiff } from './screenshotDiff';

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, body: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const named = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, check]);
}

function rgbPng(
  width: number,
  height: number,
  pixel: (x: number, y: number) => Rgb,
): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      const at = row + 1 + x * 3;
      raw[at] = r;
      raw[at + 1] = g;
      raw[at + 2] = b;
    }
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

suite('Screenshot pixel diff', () => {
  test('ignores per-channel differences within the sameColor tolerance such as macOS shadow blur rounding', () => {
    const before = rgbPng(4, 3, (x, y) =>
      x === 1 && y === 1 ? [12, 12, 12] : [16, 16, 16],
    );
    const without = rgbPng(4, 3, (x, y) =>
      x === 1 && y === 1
        ? [13, 12, 11]
        : x === 3 && y === 2
          ? [18, 16, 14]
          : [16, 16, 16],
    );

    assert.deepStrictEqual(screenshotDiff(before, without), {
      size: [4, 3],
      sizeMismatch: false,
      changed: 0,
      maxChannelDiff: 2,
      box: null,
      samples: [],
    });
  });

  test('reports changed count, bounding box, max channel diff, and up to six RGB samples when pixels differ beyond tolerance', () => {
    const before = rgbPng(5, 4, (x, y) =>
      x >= 2 && x <= 3 && y >= 1 && y <= 3 ? [220, 140, 60] : [10, 20, 30],
    );
    const without = rgbPng(5, 4, (x, y) =>
      x === 0 && y === 0 ? [9, 20, 31] : [10, 20, 30],
    );

    assert.deepStrictEqual(screenshotDiff(before, without), {
      size: [5, 4],
      sizeMismatch: false,
      changed: 6,
      maxChannelDiff: 210,
      box: { x: 2, y: 1, width: 2, height: 3 },
      samples: [
        { x: 2, y: 1, before: [220, 140, 60], without: [10, 20, 30] },
        { x: 3, y: 1, before: [220, 140, 60], without: [10, 20, 30] },
        { x: 2, y: 2, before: [220, 140, 60], without: [10, 20, 30] },
        { x: 3, y: 2, before: [220, 140, 60], without: [10, 20, 30] },
        { x: 2, y: 3, before: [220, 140, 60], without: [10, 20, 30] },
        { x: 3, y: 3, before: [220, 140, 60], without: [10, 20, 30] },
      ],
    });
  });

  test('flags a single-channel difference of three just above the sameColor tolerance', () => {
    const before = rgbPng(3, 2, () => [16, 24, 32]);
    const without = rgbPng(3, 2, (x, y) =>
      x === 2 && y === 1 ? [16, 24, 35] : [16, 24, 32],
    );

    assert.deepStrictEqual(screenshotDiff(before, without), {
      size: [3, 2],
      sizeMismatch: false,
      changed: 1,
      maxChannelDiff: 3,
      box: { x: 2, y: 1, width: 1, height: 1 },
      samples: [{ x: 2, y: 1, before: [16, 24, 32], without: [16, 24, 35] }],
    });
  });

  test('caps samples at six when more than six pixels differ', () => {
    const before = rgbPng(4, 3, () => [200, 200, 200]);
    const without = rgbPng(4, 3, () => [10, 10, 10]);

    const diff = screenshotDiff(before, without);

    assert.strictEqual(diff.changed, 12);
    assert.strictEqual(diff.samples.length, 6);
    assert.deepStrictEqual(diff.box, { x: 0, y: 0, width: 4, height: 3 });
  });

  test('reports a size mismatch without comparing mismatched buffers', () => {
    const before = rgbPng(3, 2, () => [0, 0, 0]);
    const without = rgbPng(4, 2, () => [0, 0, 0]);

    assert.deepStrictEqual(screenshotDiff(before, without), {
      size: [
        [3, 2],
        [4, 2],
      ],
      sizeMismatch: true,
      changed: 0,
      maxChannelDiff: 0,
      box: null,
      samples: [],
    });
  });
});
