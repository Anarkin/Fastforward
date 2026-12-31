import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  bytesVersion,
  fileStampOf,
  sampledVersion,
} from '../../../../lib/main/fileVersions';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

const stats = (size: number) => ({
  ino: 0n,
  size: BigInt(size),
  mtimeNs: 1_767_323_045_000_000_000n,
  ctimeNs: 1_767_323_045_000_000_000n,
  birthtimeNs: 1_767_323_045_000_000_000n,
});

suite('File versions', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('file-versions');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  const written = (name: string, bytes: Buffer) => {
    const file = path.join(folder, name);
    fs.writeFileSync(file, bytes);
    return file;
  };

  test('tells the bytes of a file apart by their length and hash, alike for alike bytes', () => {
    assert.strictEqual(
      bytesVersion(Buffer.from('aaaa')),
      bytesVersion(Buffer.from('aaaa')),
    );
    assert.notStrictEqual(
      bytesVersion(Buffer.from('aaaa')),
      bytesVersion(Buffer.from('bbbb')),
    );
    assert.notStrictEqual(
      bytesVersion(Buffer.alloc(0)),
      bytesVersion(Buffer.from([0])),
    );
  });

  test('tells files apart by their first and last bytes when the system tells them apart by nothing else, as a FAT drive or a share whose files have no id and the same size and dates', async () => {
    const size = 1024 * 1024;
    const filled = (at: number, byte: number) => {
      const bytes = Buffer.alloc(size, 0x20);
      bytes[at] = byte;
      return bytes;
    };
    const versionOf = (name: string, bytes: Buffer) =>
      sampledVersion(written(name, bytes), stats(size));
    const plain = await versionOf('plain.zip', filled(0, 0x20));
    assert.strictEqual(await versionOf('same.zip', filled(0, 0x20)), plain);
    assert.notStrictEqual(await versionOf('head.zip', filled(0, 0x21)), plain);
    assert.notStrictEqual(
      await versionOf('tail.zip', filled(size - 1, 0x21)),
      plain,
    );
    assert.notStrictEqual(
      await versionOf('end.zip', filled(size - 64 * 1024, 0x21)),
      plain,
    );
  });

  test('tells files apart by their size, id and dates as the system tells them, though their bytes are alike', async () => {
    const file = written('small.txt', Buffer.from('small'));
    const plain = await sampledVersion(file, stats(5));
    for (const changed of [
      { ...stats(5), ino: 7n },
      { ...stats(5), mtimeNs: 1n },
      { ...stats(5), ctimeNs: 1n },
      { ...stats(5), birthtimeNs: 1n },
    ]) {
      assert.notStrictEqual(await sampledVersion(file, changed), plain);
    }
    assert.notStrictEqual(
      await sampledVersion(file, { ...stats(5), ino: 17_451_448_559_236_875n }),
      await sampledVersion(file, { ...stats(5), ino: 17_451_448_559_236_876n }),
    );
  });

  test('reads a file shorter than what it samples, or empty, whole', async () => {
    const empty = written('empty.txt', Buffer.alloc(0));
    assert.ok((await sampledVersion(empty, stats(0))).length > 0);
    const short = written('short.txt', Buffer.from('abc'));
    const other = written('other.txt', Buffer.from('abd'));
    assert.notStrictEqual(
      await sampledVersion(short, stats(3)),
      await sampledVersion(other, stats(3)),
    );
  });

  test('computes content stamps for existing files, undefined for missing files, and size fallback for oversized files', async () => {
    const missing = path.join(folder, 'missing.canvas');
    assert.strictEqual(await fileStampOf(missing, 1024), undefined);
    const small = written('small.canvas', Buffer.from('{}'));
    assert.strictEqual(
      await fileStampOf(small, 1024),
      bytesVersion(Buffer.from('{}')),
    );
    const oversized = await fileStampOf(small, 1);
    assert.match(oversized ?? '', /^size:2:\d+$/);
    const unreadable = await fileStampOf(folder, 1024 * 1024);
    assert.match(unreadable ?? '', /^unreadable:/);
  });

  test('opens with O_NONBLOCK and rejects device paths and non-regular files in sampledVersion and fileStampOf', async () => {
    const file = written('plain.txt', Buffer.from('hello'));
    const flagsSeen: (string | number | undefined)[] = [];
    const realOpen = fs.promises.open;
    Reflect.set(
      fs.promises,
      'open',
      async (target: fs.PathLike, flags?: string | number, mode?: fs.Mode) => {
        flagsSeen.push(flags);
        return realOpen(target, flags, mode);
      },
    );
    try {
      await sampledVersion(file, stats(5));
      await fileStampOf(file, 1024);
      const expectedFlags =
        fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0);
      assert.deepStrictEqual(flagsSeen, [expectedFlags, expectedFlags]);
      await assert.rejects(sampledVersion(folder, stats(0)));
      if (process.platform === 'win32') {
        flagsSeen.length = 0;
        const device = path.join(folder, 'con.txt');
        await assert.rejects(sampledVersion(device, stats(0)));
        const stamp = await fileStampOf(device, 1024);
        assert.match(stamp ?? '', /^unreadable:/);
        assert.deepStrictEqual(flagsSeen, []);
      }
    } finally {
      Reflect.set(fs.promises, 'open', realOpen);
    }
  });
});
