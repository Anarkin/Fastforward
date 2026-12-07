import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  eachOnPage,
  nameAt,
  record,
} from '../../../../../tools/commander/main/windowsDirectory';

function entryBuffer(
  name: string,
  next: number,
  declaredNameLength?: number,
): Buffer {
  const encoded = Buffer.from(name, 'utf16le');
  const size = Math.max(next, record.name + encoded.length);
  const buffer = Buffer.alloc(size);
  buffer.writeUInt32LE(next, record.next);
  buffer.writeUInt32LE(declaredNameLength ?? encoded.length, record.nameLength);
  encoded.copy(buffer, record.name);
  return buffer;
}

suite('Windows directory page parsing', () => {
  test('stops at bytesWritten without reading stale trailing records or out-of-bounds names or next offsets', () => {
    const first = entryBuffer('kept.txt', 96);
    const stale = entryBuffer('stale.txt', 0);
    const page = Buffer.concat([first, stale]);
    const names: string[] = [];
    eachOnPage(page, first.length, (start) =>
      names.push(nameAt(page, start, first.length)),
    );
    assert.deepStrictEqual(names, ['kept.txt']);

    const badLength = entryBuffer('a.txt', 0, 10_000);
    const fromBadLength: string[] = [];
    eachOnPage(badLength, badLength.length, (start) =>
      fromBadLength.push(nameAt(badLength, start, badLength.length)),
    );
    assert.deepStrictEqual(fromBadLength, []);

    const tinyNext = entryBuffer('a.txt', 4);
    const fromTinyNext: string[] = [];
    eachOnPage(tinyNext, tinyNext.length, (start) =>
      fromTinyNext.push(nameAt(tinyNext, start, tinyNext.length)),
    );
    assert.deepStrictEqual(fromTinyNext, ['a.txt']);
  });
});
