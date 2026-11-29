import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { renameUnlessTaken } from '../../../../../tools/commander/main/renaming';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('renameUnlessTaken', () => {
  let folder: string;
  const at = (name: string) => path.join(folder, name);
  const listed = () =>
    fs
      .readdirSync(folder)
      .toSorted((one, other) => one.localeCompare(other, 'en'));

  beforeEach(() => {
    folder = tempFolder('renaming');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeFolder(folder);
  });

  test('renames a file and a folder, and a name to itself in another case, as the folder lists it after', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    fs.mkdirSync(at('docs'));
    await renameUnlessTaken(at('a.txt'), at('b.txt'));
    await renameUnlessTaken(at('docs'), at('notes'));
    await renameUnlessTaken(at('b.txt'), at('B.txt'));
    assert.deepStrictEqual(listed(), ['B.txt', 'notes']);
  });

  test('refuses a name another file or folder has rather than replacing it, as renaming does on macOS and Linux', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    fs.writeFileSync(at('b.txt'), 'b');
    fs.mkdirSync(at('docs'));
    fs.mkdirSync(at('empty'));
    await assert.rejects(renameUnlessTaken(at('a.txt'), at('b.txt')), {
      code: 'EEXIST',
    });
    await assert.rejects(renameUnlessTaken(at('docs'), at('empty')), {
      code: 'EEXIST',
    });
    assert.strictEqual(fs.readFileSync(at('b.txt'), 'utf8'), 'b');
    assert.deepStrictEqual(listed(), ['a.txt', 'b.txt', 'docs', 'empty']);
  });

  test('refuses a name another item has where the drive tells no identities of its files, and renames a name to itself in another case there, as every file would seem the same', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    fs.writeFileSync(at('b.txt'), 'b');
    const lstat = fs.promises.lstat.bind(fs.promises);
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (file, options) =>
      Object.assign(await lstat(file, options), { ino: 0n, dev: 1n }),
    );
    await assert.rejects(renameUnlessTaken(at('a.txt'), at('b.txt')), {
      code: 'EEXIST',
    });
    await renameUnlessTaken(at('a.txt'), at('A.txt'));
    assert.strictEqual(fs.readFileSync(at('b.txt'), 'utf8'), 'b');
    assert.deepStrictEqual(listed(), ['A.txt', 'b.txt']);
  });

  test('refuses a name another file took right after it was looked for, as a sync client or another copy may, rather than replacing it, keeping the file renamed', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    const lstat = fs.promises.lstat.bind(fs.promises);
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (file, options) => {
      if (file === at('b.txt') && !fs.existsSync(at('b.txt'))) {
        const missing = lstat(file, options);
        fs.writeFileSync(at('b.txt'), 'b');
        return missing;
      }
      return lstat(file, options);
    });
    await assert.rejects(renameUnlessTaken(at('a.txt'), at('b.txt')), {
      code: 'EEXIST',
    });
    assert.strictEqual(fs.readFileSync(at('a.txt'), 'utf8'), 'a');
    assert.strictEqual(fs.readFileSync(at('b.txt'), 'utf8'), 'b');
  });

  test('renames a file where the drive makes no hard links, as FAT, by renaming it once the name is free', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    vi.spyOn(fs.promises, 'link').mockRejectedValue(
      Object.assign(new Error('EPERM: operation not permitted, link'), {
        code: 'EPERM',
      }),
    );
    await renameUnlessTaken(at('a.txt'), at('b.txt'));
    assert.deepStrictEqual(listed(), ['b.txt']);
  });

  test('renames a file where the drive of Google Drive refuses hard links, saying the free name is a directory, by renaming it, so a file copied there lands rather than failing', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    vi.spyOn(fs.promises, 'link').mockRejectedValue(
      Object.assign(
        new Error('EISDIR: illegal operation on a directory, link'),
        { code: 'EISDIR' },
      ),
    );
    await renameUnlessTaken(at('a.txt'), at('b.txt'));
    assert.deepStrictEqual(listed(), ['b.txt']);
  });

  test('keeps the file where it was when it cannot leave its old name, as another program holds it open, rather than leaving it under both', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    vi.spyOn(fs.promises, 'unlink').mockRejectedValueOnce(
      Object.assign(new Error('EBUSY: resource busy or locked, unlink'), {
        code: 'EBUSY',
      }),
    );
    await assert.rejects(renameUnlessTaken(at('a.txt'), at('b.txt')), {
      code: 'EBUSY',
    });
    assert.deepStrictEqual(listed(), ['a.txt']);
  });
});
