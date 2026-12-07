import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { crossingDrives, run, write } from './transferFixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let folder: string;
let source: string;
let target: string;

beforeEach(() => {
  folder = tempFolder('transfer-moves');
  source = path.join(folder, 'source');
  target = path.join(folder, 'target');
  fs.mkdirSync(source);
  fs.mkdirSync(target);
});

afterEach(() => {
  vi.restoreAllMocks();
  removeFolder(folder);
});

suite('Moving to another drive', () => {
  test('keeps the file moved to another drive whose copy failed, saying why, rather than deleting it with no copy made', async () => {
    write(path.join(source, 'a.txt'), 'only copy');
    vi.spyOn(fs.promises, 'copyFile').mockRejectedValue(
      Object.assign(new Error('ENOSPC: no space left on device'), {
        code: 'ENOSPC',
      }),
    );

    const moved = await run(
      { sources: [path.join(source, 'a.txt')], target, move: true },
      { rename: crossingDrives },
    );

    vi.restoreAllMocks();
    assert.strictEqual(moved.failures.length, 1);
    assert.strictEqual(
      fs.readFileSync(path.join(source, 'a.txt'), 'utf8'),
      'only copy',
    );
    assert.deepStrictEqual(fs.readdirSync(target), []);
  });

  test.skipIf(process.platform !== 'win32')(
    'moves a read-only file across drives even when unlink rejects EPERM on read-only files and restores timestamps before read-only mode',
    async () => {
      const from = path.join(source, 'locked.bin');
      fs.writeFileSync(from, Buffer.alloc(6000, 5));
      const stamp = new Date('2021-05-06T07:08:09.000Z');
      fs.utimesSync(from, stamp, stamp);
      fs.chmodSync(from, 0o444);

      const events: string[] = [];
      const unlink = fs.promises.unlink.bind(fs.promises);
      vi.spyOn(fs.promises, 'unlink').mockImplementation(async (file) => {
        if ((fs.lstatSync(String(file)).mode & 0o200) === 0) {
          throw Object.assign(new Error('EPERM: operation not permitted'), {
            code: 'EPERM',
          });
        }
        return unlink(file);
      });
      const utimes = fs.promises.utimes.bind(fs.promises);
      vi.spyOn(fs.promises, 'utimes').mockImplementation(
        async (file, atime, mtime) => {
          if (String(file).endsWith('.part')) {
            events.push(
              (fs.lstatSync(String(file)).mode & 0o200) === 0
                ? 'utimes-readonly'
                : 'utimes-writable',
            );
          }
          return utimes(file, atime, mtime);
        },
      );
      const chmod = fs.promises.chmod.bind(fs.promises);
      vi.spyOn(fs.promises, 'chmod').mockImplementation(async (file, mode) => {
        if (String(file).endsWith('.part') && (Number(mode) & 0o200) === 0) {
          events.push('chmod-part-readonly');
        }
        return chmod(file, mode);
      });

      const moved = await run(
        { sources: [from], target, move: true },
        {
          rename: crossingDrives,
          piecesFrom: 4000,
          pieceBytes: 2000,
          cloning: false,
        },
      );

      vi.restoreAllMocks();
      assert.deepStrictEqual(moved.failures, []);
      assert.strictEqual(fs.existsSync(from), false);
      const copied = path.join(target, 'locked.bin');
      const stats = fs.statSync(copied);
      assert.strictEqual(stats.mode & 0o200, 0);
      assert.strictEqual(Math.trunc(stats.mtimeMs), stamp.getTime());
      assert.deepStrictEqual(events, [
        'utimes-writable',
        'chmod-part-readonly',
      ]);
    },
  );

  test.skipIf(process.platform !== 'win32')(
    'moves a small read-only file and a junction across drives and cleans up read-only part files via unlinked when unlink rejects EPERM',
    async () => {
      const from = path.join(source, 'small.txt');
      fs.writeFileSync(from, 'small');
      const stamp = new Date('2022-03-04T05:06:07.000Z');
      fs.utimesSync(from, stamp, stamp);
      fs.chmodSync(from, 0o444);

      const unlink = fs.promises.unlink.bind(fs.promises);
      const unlinkedParts: string[] = [];
      vi.spyOn(fs.promises, 'unlink').mockImplementation(async (file) => {
        const filePath = String(file);
        if (filePath.endsWith('.part')) {
          unlinkedParts.push(filePath);
        }
        if ((fs.lstatSync(filePath).mode & 0o200) === 0) {
          throw Object.assign(new Error('EPERM: operation not permitted'), {
            code: 'EPERM',
          });
        }
        return unlink(file);
      });
      const rm = vi.spyOn(fs.promises, 'rm');

      const moved = await run(
        { sources: [from], target, move: true },
        { rename: crossingDrives },
      );

      assert.deepStrictEqual(moved.failures, []);
      assert.strictEqual(fs.existsSync(from), false);
      const copied = path.join(target, 'small.txt');
      const stats = fs.statSync(copied);
      assert.strictEqual(stats.mode & 0o200, 0);
      assert.strictEqual(Math.trunc(stats.mtimeMs), stamp.getTime());

      const second = path.join(source, 'fails.txt');
      fs.writeFileSync(second, 'fails');
      fs.chmodSync(second, 0o444);
      const copyFile = fs.promises.copyFile.bind(fs.promises);
      vi.spyOn(fs.promises, 'copyFile').mockImplementationOnce(
        async (fromFile, toFile, mode) => {
          await copyFile(fromFile, toFile, mode);
          fs.writeFileSync(path.join(target, 'fails.txt'), 'taken');
        },
      );

      const failed = await run(
        { sources: [second], target, move: false },
        { rename: crossingDrives },
      );

      const outside = path.join(folder, 'outside');
      fs.mkdirSync(outside);
      fs.writeFileSync(path.join(outside, 'kept.txt'), 'kept');
      const junction = path.join(source, 'link');
      fs.symlinkSync(outside, junction, 'junction');
      const movedLink = await run(
        { sources: [junction], target, move: true },
        { rename: crossingDrives },
      );

      vi.restoreAllMocks();
      assert.strictEqual(failed.failures.length, 1);
      assert.strictEqual(rm.mock.calls.length, 0);
      assert.strictEqual(unlinkedParts.length, 2);
      assert.deepStrictEqual(movedLink.failures, []);
      assert.strictEqual(fs.existsSync(junction), false);
      assert.ok(fs.lstatSync(path.join(target, 'link')).isSymbolicLink());
      assert.strictEqual(
        fs.readFileSync(path.join(outside, 'kept.txt'), 'utf8'),
        'kept',
      );
      assert.deepStrictEqual(fs.readdirSync(target).toSorted(), [
        'fails.txt',
        'link',
        'small.txt',
      ]);
      assert.strictEqual(
        fs.readFileSync(path.join(target, 'fails.txt'), 'utf8'),
        'taken',
      );
    },
  );
});
