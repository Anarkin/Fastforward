import * as assert from 'node:assert';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  thumbnailKey,
  ThumbnailStore,
} from '../../../../../tools/commander/main/thumbnailStore';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const bytes = (size: number, fill = 1) => new Uint8Array(size).fill(fill);

suite('Thumbnail store', () => {
  let folder: string;

  beforeEach(() => {
    folder = path.join(tempFolder('thumbnails'), 'Thumbnails');
  });

  afterEach(() => removeFolder(path.dirname(folder)));

  test('names a thumbnail by the file, its size and time, and the size and pixels of its box, so a change to any makes another', () => {
    const key = thumbnailKey('C:\\a.png', 10, 1000, 144, 1.5);
    assert.match(key, /^[\da-f]{64}$/);
    assert.strictEqual(thumbnailKey('C:\\a.png', 10, 1000, 144, 1.5), key);
    for (const other of [
      thumbnailKey('C:\\b.png', 10, 1000, 144, 1.5),
      thumbnailKey('C:\\a.png', 11, 1000, 144, 1.5),
      thumbnailKey('C:\\a.png', 10, 1001, 144, 1.5),
      thumbnailKey('C:\\a.png', 10, 1000, 96, 1.5),
      thumbnailKey('C:\\a.png', 10, 1000, 144, 1),
    ]) {
      assert.notStrictEqual(other, key);
    }
  });

  test('names a thumbnail by the way it was made too, so one made before its shape was taken from the size its image stores, a device pixel off at 125% and 150%, is made again', () => {
    assert.notStrictEqual(
      thumbnailKey('C:\\a.png', 10, 1000, 144, 1.5),
      createHash('sha256')
        .update(JSON.stringify(['C:\\a.png', 10, 1000, 144, 1.5]))
        .digest('hex'),
    );
  });

  test('keeps a thumbnail in a file of its own in its folder, made when first needed, until asked for again, even by a store started anew', async () => {
    const store = new ThumbnailStore(folder);
    assert.strictEqual(await store.read('a'.repeat(64)), undefined);
    await store.write('a'.repeat(64), bytes(10));
    assert.deepStrictEqual(
      await new ThumbnailStore(folder).read('a'.repeat(64)),
      bytes(10),
    );
    assert.deepStrictEqual(fs.readdirSync(folder), [`${'a'.repeat(64)}.webp`]);
  });

  test('keeps a thumbnail written twice at once, as both writes shared one temporary file and the second failed', async () => {
    const store = new ThumbnailStore(folder);
    const keys = Array.from({ length: 50 }, (_, index) =>
      index.toString(16).padStart(64, '0'),
    );
    for (const key of keys) {
      await Promise.all([
        store.write(key, bytes(10, 1)),
        store.write(key, bytes(10, 2)),
      ]);
    }
    assert.deepStrictEqual(
      fs.readdirSync(folder).toSorted(),
      keys.map((key) => `${key}.webp`).toSorted(),
    );
  });

  test('deletes the temporary files an earlier run left, counting none of them', async () => {
    fs.mkdirSync(folder, { recursive: true });
    const left = `${'c'.repeat(64)}.webp.1.2.tmp`;
    fs.writeFileSync(path.join(folder, left), bytes(100));
    const store = new ThumbnailStore(folder, () => 50);
    assert.strictEqual(await store.full(), false);
    assert.deepStrictEqual(fs.readdirSync(folder), []);
  });

  test('deletes the thumbnails asked for least lately once they take more than its limit, keeping the newest', async () => {
    const store = new ThumbnailStore(folder, () => 25);
    const old = Date.now() / 1000 - 1000;
    for (const [index, name] of ['a', 'b', 'c'].entries()) {
      await store.write(name.repeat(64), bytes(10));
      fs.utimesSync(
        path.join(folder, `${name.repeat(64)}.webp`),
        old + index,
        old + index,
      );
    }
    assert.deepStrictEqual(fs.readdirSync(folder).length, 2);
    assert.ok(await store.read('c'.repeat(64)));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await store.read('b'.repeat(64));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await store.write('d'.repeat(64), bytes(10));
    assert.deepStrictEqual(fs.readdirSync(folder).toSorted(), [
      `${'b'.repeat(64)}.webp`,
      `${'d'.repeat(64)}.webp`,
    ]);
  });

  test('measures what it keeps a few files at a time, as a folder of hundreds of thousands of thumbnails asked the disk for all at once and held up every other file read', async () => {
    fs.mkdirSync(folder, { recursive: true });
    for (let index = 0; index < 200; index++) {
      fs.writeFileSync(
        path.join(folder, `${index.toString(16).padStart(64, '0')}.webp`),
        bytes(1),
      );
      fs.writeFileSync(
        path.join(
          folder,
          `${index.toString(16).padStart(64, '0')}.webp.1.${index}.tmp`,
        ),
        bytes(1),
      );
    }
    let asking = 0;
    let most = 0;
    const prefix = `${path.resolve(folder)}${path.sep}`;
    const underFolder = (target: fs.PathLike): boolean => {
      const resolved = path.resolve(String(target));
      return process.platform === 'win32'
        ? resolved.toLowerCase().startsWith(prefix.toLowerCase())
        : resolved.startsWith(prefix);
    };
    const counted =
      <Arguments extends [fs.PathLike, ...unknown[]], Result>(
        original: (...given: Arguments) => Promise<Result>,
      ) =>
      async (...given: Arguments): Promise<Result> => {
        if (!underFolder(given[0])) {
          return original(...given);
        }
        asking += 1;
        most = Math.max(most, asking);
        try {
          return await original(...given);
        } finally {
          asking -= 1;
        }
      };
    const originalStat = fs.promises.stat.bind(fs.promises);
    const originalRm = fs.promises.rm.bind(fs.promises);
    const stat = vi
      .spyOn(fs.promises, 'stat')
      .mockImplementation(counted(originalStat));
    const rm = vi
      .spyOn(fs.promises, 'rm')
      .mockImplementation(counted(originalRm));
    try {
      const store = new ThumbnailStore(folder, () => 150);
      assert.strictEqual(await store.full(), true);
      await store.write('f'.repeat(64), bytes(1));
    } finally {
      stat.mockRestore();
      rm.mockRestore();
    }

    assert.ok(most > 1 && most <= 16, `${most} at once`);
    assert.strictEqual(fs.readdirSync(folder).length, 135);
  });

  test('reads nothing for a name that is no key, so no path can be asked for', async () => {
    const store = new ThumbnailStore(folder);
    await store.write('a'.repeat(64), bytes(10));
    assert.strictEqual(await store.read('../secret'), undefined);
    await store.write('../secret', bytes(10));
    assert.deepStrictEqual(fs.readdirSync(path.dirname(folder)), [
      'Thumbnails',
    ]);
  });

  test('knows which thumbnails it keeps without reading them, nothing for a name that is no key', async () => {
    const store = new ThumbnailStore(folder);
    await store.write('a'.repeat(64), bytes(10));
    assert.strictEqual(await store.has('a'.repeat(64)), true);
    assert.strictEqual(await store.has('b'.repeat(64)), false);
    assert.strictEqual(await store.has('../secret'), false);
  });

  test('is full once its thumbnails take its limit, read anew each time as the settings may change it, so filling a folder can stop before it deletes what it made', async () => {
    let limit = 100;
    const store = new ThumbnailStore(folder, () => limit);
    assert.strictEqual(await store.full(), false);
    await store.write('a'.repeat(64), bytes(60));
    assert.strictEqual(await store.full(), false);
    limit = 50;
    assert.strictEqual(await store.full(), true);
    assert.strictEqual(await new ThumbnailStore(folder, () => 50).full(), true);
  });

  test('does not double-count the first thumbnail written before measuring, nor falsely report full or trim it away', async () => {
    const store = new ThumbnailStore(folder, () => 100);
    await store.write('a'.repeat(64), bytes(50));
    assert.strictEqual(await store.full(), false);
    assert.deepStrictEqual(fs.readdirSync(folder), [`${'a'.repeat(64)}.webp`]);
  });

  test('waits for initial measuring to clean stale temporary files before creating a new temporary file', async () => {
    fs.mkdirSync(folder, { recursive: true });
    const stale = path.join(folder, `${'b'.repeat(64)}.webp.1.1.tmp`);
    fs.writeFileSync(stale, bytes(100));

    const store = new ThumbnailStore(folder, () => 1000);
    const removingStale = Promise.withResolvers<void>();
    const finishMeasure = Promise.withResolvers<void>();
    const originalRm = fs.promises.rm.bind(fs.promises);
    const rm = vi
      .spyOn(fs.promises, 'rm')
      .mockImplementation(async (target, options) => {
        if (String(target).endsWith('.tmp')) {
          removingStale.resolve();
          await finishMeasure.promise;
        }
        return originalRm(target, options);
      });
    try {
      const measuring = store.full();
      await removingStale.promise;
      const writing = store.write('a'.repeat(64), bytes(20));
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.strictEqual(
        fs.readdirSync(folder).some((name) => name.startsWith('a'.repeat(64))),
        false,
      );
      finishMeasure.resolve();
      const [wasFull] = await Promise.all([measuring, writing]);
      assert.strictEqual(wasFull, false);
    } finally {
      rm.mockRestore();
    }
    assert.deepStrictEqual(await store.read('a'.repeat(64)), bytes(20));
    assert.deepStrictEqual(fs.readdirSync(folder), [`${'a'.repeat(64)}.webp`]);
  });

  test('serializes concurrent trims and keeps stored size accurate when another write lands during a trim', async () => {
    const store = new ThumbnailStore(folder, () => 25);
    const old = Date.now() / 1000 - 1000;
    await store.write('a'.repeat(64), bytes(10));
    fs.utimesSync(path.join(folder, `${'a'.repeat(64)}.webp`), old, old);
    await store.write('b'.repeat(64), bytes(10));
    fs.utimesSync(
      path.join(folder, `${'b'.repeat(64)}.webp`),
      old + 1,
      old + 1,
    );

    const inTrim = Promise.withResolvers<void>();
    const releaseTrim = Promise.withResolvers<void>();
    const wroteDuringTrim = Promise.withResolvers<void>();
    let trimsRunning = 0;
    let peakTrims = 0;
    let pausedOnce = false;
    const dFile = path.join(folder, `${'d'.repeat(64)}.webp`);
    const originalRm = fs.promises.rm.bind(fs.promises);
    const originalRename = fs.promises.rename.bind(fs.promises);
    const rm = vi
      .spyOn(fs.promises, 'rm')
      .mockImplementation(async (target, options) => {
        if (String(target).endsWith('.webp')) {
          trimsRunning++;
          peakTrims = Math.max(peakTrims, trimsRunning);
          try {
            if (!pausedOnce) {
              pausedOnce = true;
              inTrim.resolve();
              await releaseTrim.promise;
            }
            return await originalRm(target, options);
          } finally {
            trimsRunning--;
          }
        }
        return originalRm(target, options);
      });
    const rename = vi
      .spyOn(fs.promises, 'rename')
      .mockImplementation(async (from, to) => {
        const result = await originalRename(from, to);
        if (String(to) === dFile) {
          wroteDuringTrim.resolve();
        }
        return result;
      });
    try {
      const firstTrim = store.write('c'.repeat(64), bytes(10));
      await inTrim.promise;
      const concurrentWrite = store.write('d'.repeat(64), bytes(10));
      await wroteDuringTrim.promise;
      await Promise.resolve();
      releaseTrim.resolve();
      await Promise.all([firstTrim, concurrentWrite]);
    } finally {
      rm.mockRestore();
      rename.mockRestore();
    }

    assert.strictEqual(peakTrims, 1);
    const diskBytes = fs
      .readdirSync(folder)
      .filter((name) => name.endsWith('.webp'))
      .reduce(
        (sum, name) => sum + fs.statSync(path.join(folder, name)).size,
        0,
      );
    assert.ok(diskBytes <= 25, `diskBytes ${diskBytes} exceeded 25`);
    assert.strictEqual(await store.full(), diskBytes >= 25);
  });

  test('does not re-scan the cache after a small write lands during a trim when the trimmed total is already under limit', async () => {
    const store = new ThumbnailStore(folder, () => 100);
    const old = Date.now() / 1000 - 1000;
    for (const [index, name] of ['a', 'b', 'c', 'd', 'e'].entries()) {
      await store.write(name.repeat(64), bytes(20));
      fs.utimesSync(
        path.join(folder, `${name.repeat(64)}.webp`),
        old + index,
        old + index,
      );
    }

    const inTrim = Promise.withResolvers<void>();
    const releaseTrim = Promise.withResolvers<void>();
    const smallLanded = Promise.withResolvers<void>();
    let paused = false;
    const smallFile = path.join(folder, `${'9'.repeat(64)}.webp`);
    const originalRm = fs.promises.rm.bind(fs.promises);
    const originalRename = fs.promises.rename.bind(fs.promises);
    const readdir = vi.spyOn(fs.promises, 'readdir');
    const rm = vi
      .spyOn(fs.promises, 'rm')
      .mockImplementation(async (target, options) => {
        if (!paused && String(target).endsWith('.webp')) {
          paused = true;
          inTrim.resolve();
          await releaseTrim.promise;
        }
        return originalRm(target, options);
      });
    const rename = vi
      .spyOn(fs.promises, 'rename')
      .mockImplementation(async (from, to) => {
        const result = await originalRename(from, to);
        if (String(to) === smallFile) {
          smallLanded.resolve();
        }
        return result;
      });
    let readdirCalls = 0;
    try {
      const trimming = store.write('f'.repeat(64), bytes(20));
      await inTrim.promise;
      const smallWrite = store.write('9'.repeat(64), bytes(5));
      await smallLanded.promise;
      await Promise.resolve();
      releaseTrim.resolve();
      await Promise.all([trimming, smallWrite]);
      readdirCalls = readdir.mock.calls.length;
    } finally {
      readdir.mockRestore();
      rm.mockRestore();
      rename.mockRestore();
    }

    assert.strictEqual(readdirCalls, 1);
    assert.strictEqual(await store.full(), false);
  });

  test('trims cached thumbnails immediately when trimToLimit runs after lowering the limit', async () => {
    let limit = 100;
    const store = new ThumbnailStore(folder, () => limit);
    const old = Date.now() / 1000 - 1000;
    for (const [index, name] of ['a', 'b', 'c', 'd'].entries()) {
      await store.write(name.repeat(64), bytes(20));
      fs.utimesSync(
        path.join(folder, `${name.repeat(64)}.webp`),
        old + index,
        old + index,
      );
    }
    assert.strictEqual(fs.readdirSync(folder).length, 4);
    limit = 35;
    await store.trimToLimit();
    assert.deepStrictEqual(fs.readdirSync(folder).toSorted(), [
      `${'d'.repeat(64)}.webp`,
    ]);
  });
});
