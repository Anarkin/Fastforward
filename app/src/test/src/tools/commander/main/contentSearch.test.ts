import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { blockBytes, type ReadBytes } from '../../../../../lib/main/fileBlocks';
import { fileContainsText } from '../../../../../tools/commander/main/contentSearch';

function inMemory(bytes: Buffer): {
  read: ReadBytes;
  size: number;
  calls: (readonly [number, number])[];
} {
  const calls: (readonly [number, number])[] = [];
  return {
    calls,
    read: (position, length) => {
      calls.push([position, length]);
      return Promise.resolve(
        bytes.subarray(position, Math.min(bytes.length, position + length)),
      );
    },
    size: bytes.length,
  };
}

suite('Searching file contents', () => {
  test('matches UTF-8 and UTF-16 text with case, whole-word, and regex options, and skips binary files', async () => {
    const utf8 = inMemory(Buffer.from('Hello World\nSecond Line', 'utf8'));
    assert.strictEqual(
      await fileContainsText(
        'a.txt',
        utf8.size,
        { query: 'world', options: plainSearch },
        'utf-8',
        { read: utf8.read },
      ),
      'match',
    );
    assert.strictEqual(
      await fileContainsText(
        'a.txt',
        utf8.size,
        { query: 'world', options: { ...plainSearch, caseSensitive: true } },
        'utf-8',
        { read: utf8.read },
      ),
      'none',
    );
    assert.strictEqual(
      await fileContainsText(
        'a.txt',
        utf8.size,
        { query: '^Second', options: { ...plainSearch, regex: true } },
        'utf-8',
        { read: utf8.read },
      ),
      'match',
    );

    const utf16 = inMemory(
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from('Needle inside UTF-16', 'utf16le'),
      ]),
    );
    assert.strictEqual(
      await fileContainsText(
        'wide.txt',
        utf16.size,
        { query: 'needle', options: plainSearch },
        'utf-8',
        { read: utf16.read },
      ),
      'match',
    );

    const binary = inMemory(
      Buffer.concat([
        Buffer.from([0x89, 0x50, 0x00, 0x01]),
        Buffer.from('needle'),
      ]),
    );
    assert.strictEqual(
      await fileContainsText(
        'bin.dat',
        binary.size,
        { query: 'needle', options: plainSearch },
        'utf-8',
        { read: binary.read },
      ),
      'none',
    );
  });

  test('reuses the initial sample without re-reading small files, clamps reads on files above 64 KiB, and reports slow regex searches', async () => {
    const small = inMemory(Buffer.from('alpha beta gamma', 'utf8'));
    assert.strictEqual(
      await fileContainsText(
        'small.txt',
        small.size,
        { query: 'missing', options: plainSearch },
        'utf-8',
        { read: small.read },
      ),
      'none',
    );
    assert.deepStrictEqual(small.calls, [[0, small.size]]);

    const large = inMemory(
      Buffer.concat([
        Buffer.alloc(blockBytes + 100, 0x61),
        Buffer.from('\nfound-tail\n', 'utf8'),
      ]),
    );
    assert.strictEqual(
      await fileContainsText(
        'large.txt',
        large.size,
        { query: 'found-tail', options: plainSearch },
        'utf-8',
        { read: large.read },
      ),
      'match',
    );
    assert.deepStrictEqual(large.calls, [
      [0, blockBytes],
      [blockBytes, large.size - blockBytes],
    ]);

    assert.strictEqual(
      await fileContainsText(
        'slow.txt',
        small.size,
        { query: '(a+)+b', options: { ...plainSearch, regex: true } },
        'utf-8',
        {
          read: small.read,
          patterns: {
            ranges: () => Promise.resolve('slow'),
            matching: () => Promise.resolve('slow'),
            close: () => undefined,
          },
        },
      ),
      'slow',
    );
  });

  test('stops immediately when aborted or empty', async () => {
    const data = inMemory(Buffer.from('needle', 'utf8'));
    const controller = new AbortController();
    controller.abort();
    assert.strictEqual(
      await fileContainsText(
        'a.txt',
        data.size,
        { query: 'needle', options: plainSearch },
        'utf-8',
        { read: data.read, signal: controller.signal },
      ),
      'none',
    );
    assert.strictEqual(
      await fileContainsText(
        'empty.txt',
        0,
        { query: 'needle', options: plainSearch },
        'utf-8',
        { read: data.read },
      ),
      'none',
    );
  });
});
