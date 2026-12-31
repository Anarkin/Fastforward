import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  DecodedCopies,
  decodedSides,
} from '../../../../../tools/diff/main/decodedSides';
import { compareMaxBytes } from '../../../../../tools/diff/main/compare';
import { fsPromises } from '../../../../../lib/main/files';
import { tempFolder } from '../../../../helpers/tempFolders';

const codePage = () => Promise.resolve('windows-1252' as const);

suite('Sides of a diff read in their encodings', () => {
  test('compares a file of UTF-16 or of the code page of the system by a copy of its text in UTF-8, made once for the same bytes, naming its encoding, and leaves a file of UTF-8 and a binary file as they are', async () => {
    const folder = tempFolder('decoded-sides');
    const copies = path.join(folder, 'copies');
    const utf16 = path.join(folder, 'wide.txt');
    const latin = path.join(folder, 'latin.txt');
    const plain = path.join(folder, 'plain.txt');
    const binary = path.join(folder, 'data.bin');
    fs.writeFileSync(
      utf16,
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from('café\r\n', 'utf16le'),
      ]),
    );
    fs.writeFileSync(latin, Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    fs.writeFileSync(plain, 'café\n');
    fs.writeFileSync(binary, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]));

    const decoded = await decodedSides(
      { old: utf16, new: latin },
      copies,
      codePage,
    );
    const again = await decodedSides(
      { old: utf16, new: plain },
      copies,
      codePage,
    );
    const left = await decodedSides(
      { old: plain, new: binary },
      copies,
      codePage,
    );

    assert.deepStrictEqual(
      {
        texts: [decoded.read.old, decoded.read.new].map((file) =>
          fs.readFileSync(file, 'utf8'),
        ),
        names: [decoded.read.old, decoded.read.new].map((file) =>
          path.basename(file),
        ),
        inCopies: [decoded.read.old, decoded.read.new].every((file) =>
          file.startsWith(copies),
        ),
        encodings: decoded.encodings,
      },
      {
        texts: ['café\r\n', 'café\n'],
        names: ['wide.txt', 'latin.txt'],
        inCopies: true,
        encodings: { old: 'utf-16le', new: 'windows-1252' },
      },
    );
    assert.deepStrictEqual(again, {
      read: { old: decoded.read.old, new: plain },
      encodings: { old: 'utf-16le' },
    });
    assert.deepStrictEqual(left, {
      read: { old: plain, new: binary },
      encodings: {},
    });
  });

  test('names the sides of UTF-8 read with a byte order mark, which their copies leave out, as one of UTF-16 is told by its mark anyway', async () => {
    const folder = tempFolder('decoded-sides-bom');
    const copies = path.join(folder, 'copies');
    const plain = path.join(folder, 'plain.txt');
    const marked = path.join(folder, 'marked.txt');
    fs.writeFileSync(plain, 'café\n');
    fs.writeFileSync(marked, '﻿café\n');

    const decoded = await decodedSides(
      { old: plain, new: marked },
      copies,
      codePage,
    );

    assert.deepStrictEqual(decoded.encodings, { new: 'utf-8' });
    assert.deepStrictEqual(decoded.withBom, ['new']);
    assert.strictEqual(fs.readFileSync(decoded.read.new, 'utf8'), 'café\n');
  });

  test('leaves a side past the most bytes the diff compares as it is, reading none of it to decode, as the comparison is refused for it anyway', async () => {
    const folder = tempFolder('decoded-sides-large');
    const large = path.join(folder, 'large.txt');
    fs.writeFileSync(large, Buffer.from([0xff, 0xfe, 0x61, 0x00]));
    fs.truncateSync(large, compareMaxBytes + 1);
    const plain = path.join(folder, 'plain.txt');
    fs.writeFileSync(plain, 'a\n');
    assert.deepStrictEqual(
      await decodedSides(
        { old: large, new: plain },
        path.join(folder, 'copies'),
        codePage,
      ),
      { read: { old: large, new: plain }, encodings: {} },
    );
  });

  test('reads nothing that is not a regular file, as a named pipe blocked the reading for good', async () => {
    const folder = tempFolder('decoded-sides-folder');
    const inside = path.join(folder, 'inside');
    fs.mkdirSync(inside);
    assert.deepStrictEqual(
      await decodedSides(
        { old: inside, new: inside },
        path.join(folder, 'copies'),
        codePage,
      ),
      { read: { old: inside, new: inside }, encodings: {} },
    );
  });

  test('skips decoding both sides when their combined size exceeds compareMaxBytes even if each individual file fits', async () => {
    const folder = tempFolder('decoded-sides-combined');
    const copies = path.join(folder, 'copies');
    const halfPlus = Math.floor(compareMaxBytes / 2) + 1024;
    const oldFile = path.join(folder, 'old.txt');
    const newFile = path.join(folder, 'new.txt');
    fs.writeFileSync(oldFile, Buffer.from([0xff, 0xfe, 0x61, 0x00]));
    fs.truncateSync(oldFile, halfPlus);
    fs.writeFileSync(newFile, Buffer.from([0xff, 0xfe, 0x62, 0x00]));
    fs.truncateSync(newFile, halfPlus);

    const decoded = await decodedSides(
      { old: oldFile, new: newFile },
      copies,
      codePage,
    );
    assert.deepStrictEqual(decoded, {
      read: { old: oldFile, new: newFile },
      encodings: {},
    });
    assert.strictEqual(fs.existsSync(copies), false);
  });

  test('keeps decoded copies alive when an overlapping decode discards the same hash directory or when a tab reopens during rm', async () => {
    const folder = tempFolder('decoded-copies-race');
    const copies = path.join(folder, 'copies');
    const oldFile = path.join(folder, 'old.txt');
    const newFile = path.join(folder, 'new.txt');
    fs.writeFileSync(
      oldFile,
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from('café\n', 'utf16le'),
      ]),
    );
    fs.writeFileSync(newFile, 'plain\n');

    const store = new DecodedCopies(copies);
    store.open('t1');
    const readable = { old: oldFile, new: newFile };

    const first = await store.decode(readable, codePage);
    const second = await store.decode(readable, codePage);
    store.discard(readable, first.read);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(fs.existsSync(second.read.old), true);
    store.track('t1', readable, second.read, true);
    assert.strictEqual(fs.readFileSync(second.read.old, 'utf8'), 'café\n');

    const rmEntered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const originalRm = fsPromises.rm.bind(fsPromises);
    let intercepted = false;
    const origDesc = Object.getOwnPropertyDescriptor(fsPromises, 'rm');
    Object.defineProperty(fsPromises, 'rm', {
      configurable: true,
      writable: true,
      value: async (
        target: fs.PathLike,
        options?: fs.RmOptions,
      ): Promise<void> => {
        if (!intercepted) {
          intercepted = true;
          rmEntered.resolve();
          await gate.promise;
        }
        await originalRm(target, options);
      },
    });
    try {
      store.release('t1');
      await rmEntered.promise;
      store.open('t2');
      let decodeFinished = false;
      const reopened = store.decode(readable, codePage).then((decoded) => {
        decodeFinished = true;
        return decoded;
      });
      await new Promise((resolve) => setTimeout(resolve, 25));
      assert.strictEqual(decodeFinished, false);
      gate.resolve();
      const result = await reopened;
      assert.strictEqual(intercepted, true);
      store.track('t2', readable, result.read, true);
      assert.strictEqual(fs.existsSync(result.read.old), true);
      assert.strictEqual(fs.readFileSync(result.read.old, 'utf8'), 'café\n');
    } finally {
      if (origDesc !== undefined) {
        Object.defineProperty(fsPromises, 'rm', origDesc);
      }
      store.clear();
    }
  });
});
