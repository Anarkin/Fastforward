import * as assert from 'node:assert';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  nodeSizeReader,
  windowsSizeReader,
  type DirectoryKoffi,
} from '../../../../../tools/commander/main/sizeReaders';
import {
  noMoreFiles,
  record,
} from '../../../../../tools/commander/main/windowsDirectory';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let folder = '';

beforeEach(() => {
  folder = tempFolder('size-readers');
  fs.writeFileSync(path.join(folder, 'three.bin'), 'abc');
  fs.writeFileSync(path.join(folder, 'four.bin'), 'abcd');
  fs.mkdirSync(path.join(folder, 'inside'));
  fs.writeFileSync(path.join(folder, 'inside', 'big.bin'), 'x'.repeat(100));
  fs.symlinkSync(
    path.join(folder, 'inside'),
    path.join(folder, 'linked'),
    'junction',
  );
  if (process.platform !== 'win32') {
    fs.symlinkSync(
      path.join(folder, 'inside', 'big.bin'),
      path.join(folder, 'big link'),
    );
  }
});

afterEach(() => {
  removeFolder(folder);
});

const sorted = (read: ReturnType<ReturnType<typeof nodeSizeReader>>) =>
  read && { ...read, folders: read.folders.toSorted() };

function writeRecord(
  page: Buffer,
  at: number,
  next: number,
  name: string,
  size: number,
): number {
  const encoded = Buffer.from(name, 'utf16le');
  page.writeUInt32LE(next, at + record.next);
  page.writeBigUInt64LE(BigInt(size), at + record.size);
  page.writeUInt32LE(0, at + record.attributes);
  page.writeUInt32LE(encoded.length, at + record.nameLength);
  page.writeUInt32LE(0, at + record.reparseTag);
  encoded.copy(page, at + record.name);
  return at + record.name + encoded.length;
}

suite('Reading the sizes in a folder', () => {
  test('adds up the bytes of its files and names the folders in it, going into no link and counting none, with Node', () => {
    const read = nodeSizeReader();

    assert.deepStrictEqual(sorted(read(folder)), {
      bytes: 7,
      folders: [path.join(folder, 'inside')],
    });
    assert.deepStrictEqual(read(path.join(folder, 'inside')), {
      bytes: 100,
      folders: [],
    });
    assert.strictEqual(read(path.join(folder, 'gone')), undefined);
    let checks = 0;
    assert.strictEqual(
      read(folder, () => {
        checks += 1;
        return checks >= 2;
      }),
      undefined,
    );
    assert.strictEqual(checks, 2);
  });

  test.runIf(process.platform === 'win32')(
    'reads the same through NtQueryDirectoryFile on Windows, which reads the size of files the system holds open too',
    () => {
      const load = createRequire(__filename);
      const read = windowsSizeReader(load('koffi'));

      assert.deepStrictEqual(
        sorted(read(folder)),
        sorted(nodeSizeReader()(folder)),
      );
      assert.deepStrictEqual(read(path.join(folder, 'inside')), {
        bytes: 100,
        folders: [],
      });
      assert.strictEqual(read(path.join(folder, 'gone')), undefined);
    },
  );

  test('rejects positive non-zero NTSTATUS, zeroes IO_STATUS_BLOCK, and ignores stale page bytes past bytesWritten', () => {
    const statusZeroed: boolean[] = [];
    let call = 0;
    let mode: 'stale' | 'pending' | 'empty' = 'stale';
    const fakeKoffi: DirectoryKoffi = {
      load: () => ({
        func: (signature: string) => {
          if (signature.includes('CreateFileW')) {
            return () => 1n;
          }
          if (signature.includes('CloseHandle')) {
            return () => 1;
          }
          return (...args: unknown[]) => {
            const status = args[4];
            const page = args[5];
            assert.ok(Buffer.isBuffer(status));
            assert.ok(Buffer.isBuffer(page));
            statusZeroed.push(status.every((byte) => byte === 0));
            if (mode === 'pending') {
              return 0x103;
            }
            if (mode === 'empty') {
              status.writeBigUInt64LE(0n, 8);
              return 0;
            }
            call += 1;
            if (call === 1) {
              writeRecord(page, 0, 96, 'first.bin', 10);
              const end = writeRecord(page, 96, 0, 'second.bin', 500);
              status.writeBigUInt64LE(BigInt(end), 8);
              return 0;
            }
            if (call === 2) {
              writeRecord(page, 0, 96, 'third.bin', 7);
              status.writeBigUInt64LE(96n, 8);
              return 0;
            }
            return noMoreFiles;
          };
        },
      }),
    };

    const read = windowsSizeReader(fakeKoffi);
    assert.deepStrictEqual(read('C:\\fake'), { bytes: 517, folders: [] });
    assert.deepStrictEqual(statusZeroed, [true, true, true]);

    mode = 'pending';
    assert.strictEqual(read('C:\\fake'), undefined);

    mode = 'empty';
    assert.deepStrictEqual(read('C:\\fake'), { bytes: 0, folders: [] });
  });

  test('stops enumerating and closes the Win32 handle when cooperative stop is signalled', () => {
    let closed = 0;
    let calls = 0;
    let stopNow = false;
    const fakeKoffi: DirectoryKoffi = {
      load: () => ({
        func: (signature: string) => {
          if (signature.includes('CreateFileW')) {
            return () => 1n;
          }
          if (signature.includes('CloseHandle')) {
            return () => {
              closed += 1;
              return 1;
            };
          }
          return (...args: unknown[]) => {
            calls += 1;
            const status = args[4];
            const page = args[5];
            assert.ok(Buffer.isBuffer(status));
            assert.ok(Buffer.isBuffer(page));
            const end = writeRecord(page, 0, 0, 'a.bin', 10);
            status.writeBigUInt64LE(BigInt(end), 8);
            stopNow = true;
            return 0;
          };
        },
      }),
    };
    const read = windowsSizeReader(fakeKoffi);
    assert.strictEqual(
      read('C:\\fake', () => stopNow),
      undefined,
    );
    assert.strictEqual(calls, 1);
    assert.strictEqual(closed, 1);
  });
});
