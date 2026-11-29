import * as assert from 'node:assert';
import { crc32, deflateSync } from 'node:zlib';
import { suite, test } from 'vitest';
import { screenshotPixels } from './screenshotPixels';

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, body: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const named = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, check]);
}

function header(
  width: number,
  height: number,
  { depth = 8, colorType = 6, interlaced = 0 } = {},
): Buffer {
  const body = Buffer.alloc(13);
  body.writeUInt32BE(width, 0);
  body.writeUInt32BE(height, 4);
  body[8] = depth;
  body[9] = colorType;
  body[12] = interlaced;
  return chunk('IHDR', body);
}

function predicted(
  filter: number,
  left: number,
  up: number,
  upLeft: number,
): number {
  if (filter === 1) {
    return left;
  }
  if (filter === 2) {
    return up;
  }
  if (filter === 3) {
    return Math.floor((left + up) / 2);
  }
  if (filter === 4) {
    const estimate = left + up - upLeft;
    const [nearest] = [left, up, upLeft]
      .map((value, order) => ({
        value,
        order,
        off: Math.abs(estimate - value),
      }))
      .toSorted((one, other) => one.off - other.off || one.order - other.order);
    return nearest?.value ?? 0;
  }
  return 0;
}

function png(
  rows: readonly (readonly number[])[],
  channels: 3 | 4,
  filters: readonly number[],
): Buffer {
  const width = (rows[0]?.length ?? 0) / channels;
  const filtered = rows.flatMap((row, y) => {
    const filter = filters[y % filters.length] ?? 0;
    const above = rows[y - 1];
    return [
      filter,
      ...row.map((value, x) => {
        const left = x >= channels ? (row[x - channels] ?? 0) : 0;
        const up = above?.[x] ?? 0;
        const upLeft = x >= channels ? (above?.[x - channels] ?? 0) : 0;
        return (value - predicted(filter, left, up, upLeft) + 256) & 0xff;
      }),
    ];
  });
  const compressed = deflateSync(Buffer.from(filtered));
  const half = Math.floor(compressed.length / 2);
  return Buffer.concat([
    signature,
    header(width, rows.length, { colorType: channels === 4 ? 6 : 2 }),
    chunk('IDAT', compressed.subarray(0, half)),
    chunk('IDAT', compressed.subarray(half)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function rowsOf(width: number, height: number, channels: number): number[][] {
  return Array.from({ length: height }, (_row, y) =>
    Array.from(
      { length: width * channels },
      (_value, at) => (at * 37 + y * 101 + ((at * y) % 13) * 19) % 256,
    ),
  );
}

function bgraOf(rows: readonly (readonly number[])[], channels: number) {
  return Buffer.from(
    rows.flatMap((row) =>
      Array.from({ length: row.length / channels }, (_, pixel) => {
        const at = pixel * channels;
        return [
          row[at + 2] ?? 0,
          row[at + 1] ?? 0,
          row[at] ?? 0,
          channels === 4 ? (row[at + 3] ?? 0) : 0xff,
        ];
      }).flat(),
    ),
  );
}

suite('Screenshot pixels', () => {
  test('reads a screenshot into blue, green, red and alpha a pixel, as the bitmaps of nativeImage held them, through every filter a row of a PNG may be written with and its data split into chunks', () => {
    const rows = rowsOf(23, 10, 4);

    const seen = screenshotPixels(png(rows, 4, [0, 1, 2, 3, 4]));

    assert.deepStrictEqual(
      { width: seen.width, height: seen.height, bgra: seen.bgra },
      { width: 23, height: 10, bgra: bgraOf(rows, 4) },
    );
  });

  test('reads a screenshot of red, green and blue alone as opaque', () => {
    const rows = rowsOf(17, 6, 3);

    const seen = screenshotPixels(png(rows, 3, [4, 3, 2, 1, 0]));

    assert.deepStrictEqual(seen.bgra, bgraOf(rows, 3));
  });

  test('refuses what is no PNG, and a PNG of another depth, of a palette or interlaced, rather than reading its bytes as pixels', () => {
    const end = chunk('IEND', Buffer.alloc(0));
    for (const made of [
      Buffer.from('GIF89a'),
      Buffer.concat([signature, header(1, 1, { depth: 16 }), end]),
      Buffer.concat([signature, header(1, 1, { colorType: 3 }), end]),
      Buffer.concat([signature, header(1, 1, { interlaced: 1 }), end]),
    ]) {
      assert.throws(() => screenshotPixels(made));
    }
  });
});
