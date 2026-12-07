import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  renameUnlessTaken,
  sameName,
} from '../../../../../tools/commander/main/renaming';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { holdAlone } from '../../../../helpers/fileHolds';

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
    await renameUnlessTaken(at('a.txt'), at('b.txt'), 'linux');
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
    await renameUnlessTaken(at('a.txt'), at('b.txt'), 'linux');
    assert.deepStrictEqual(listed(), ['b.txt']);
  });

  test('renames a file where the drive refuses a hard link in a way no list of drives foresaw, by a code of its own or none, by renaming it once the name is free, so a copy onto a drive not met before does not fail', async () => {
    const refusals = [
      Object.assign(new Error('UNKNOWN: unknown error, link'), {
        code: 'UNKNOWN',
      }),
      new Error('the drive refused the link'),
    ];
    for (const [index, refusal] of refusals.entries()) {
      fs.writeFileSync(at(`a${index}.txt`), 'a');
      vi.spyOn(fs.promises, 'link').mockRejectedValueOnce(refusal);
      await renameUnlessTaken(
        at(`a${index}.txt`),
        at(`b${index}.txt`),
        'linux',
      );
    }
    assert.deepStrictEqual(listed(), ['b0.txt', 'b1.txt']);
  });

  test('refuses a name a hard link finds taken, keeping the file where it was rather than renaming it over the other, whatever the drive', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    vi.spyOn(fs.promises, 'link').mockRejectedValueOnce(
      Object.assign(new Error('EEXIST: file already exists, link'), {
        code: 'EEXIST',
      }),
    );
    const renamed = vi.spyOn(fs.promises, 'rename');
    await assert.rejects(renameUnlessTaken(at('a.txt'), at('b.txt'), 'linux'), {
      code: 'EEXIST',
    });
    assert.strictEqual(renamed.mock.calls.length, 0);
    assert.deepStrictEqual(listed(), ['a.txt']);
  });

  test('keeps the file under its new name when another program took its old name away right after it was linked, rather than deleting the only name it had left', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    vi.spyOn(fs.promises, 'unlink').mockImplementationOnce(async (file) => {
      fs.rmSync(file);
      throw Object.assign(new Error('ENOENT: no such file, unlink'), {
        code: 'ENOENT',
      });
    });
    await renameUnlessTaken(at('a.txt'), at('b.txt'), 'linux');
    assert.deepStrictEqual(listed(), ['b.txt']);
    assert.strictEqual(fs.readFileSync(at('b.txt'), 'utf8'), 'a');
  });

  test('leaves the file under its new name alone when the drive made the hard link but said it failed, as a share whose answer was lost may, rather than leaving it under both names', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    const link = fs.promises.link.bind(fs.promises);
    vi.spyOn(fs.promises, 'link').mockImplementationOnce(async (from, to) => {
      await link(from, to);
      throw Object.assign(new Error('EIO: i/o error, link'), { code: 'EIO' });
    });
    await renameUnlessTaken(at('a.txt'), at('b.txt'), 'linux');
    assert.deepStrictEqual(listed(), ['b.txt']);
  });

  test('refuses a name a hard link of the same file has, as it is another name, not the same one in another case, rather than leaving the file under both', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    fs.linkSync(at('a.txt'), at('b.txt'));
    await assert.rejects(renameUnlessTaken(at('a.txt'), at('b.txt')), {
      code: 'EEXIST',
    });
    assert.deepStrictEqual(listed(), ['a.txt', 'b.txt']);
  });

  test('takes two names for one that differ only in case or in the form of their Unicode, as the drives of Windows and macOS do, so a rename of either kind goes ahead rather than being refused as a name taken', () => {
    const composed = 'café.txt';
    const decomposed = 'café.txt';
    assert.deepStrictEqual(
      [
        sameName(at('readme.md'), at('README.md')),
        sameName(at(decomposed), at(composed.toUpperCase())),
        sameName(at('a.txt'), at('b.txt')),
      ],
      [true, true, false],
    );
  });

  test('reports a rename that went through though the old name cannot be looked at after it, as a drive may refuse that look for a moment', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    vi.spyOn(fs.promises, 'link').mockRejectedValueOnce(
      Object.assign(new Error('EPERM: not permitted, link'), { code: 'EPERM' }),
    );
    const lstat = fs.promises.lstat.bind(fs.promises);
    let renamed = false;
    const rename = fs.promises.rename.bind(fs.promises);
    vi.spyOn(fs.promises, 'rename').mockImplementationOnce(async (from, to) => {
      await rename(from, to);
      renamed = true;
    });
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (file, options) => {
      if (renamed && file === at('a.txt')) {
        throw Object.assign(new Error('EBUSY: busy, lstat'), { code: 'EBUSY' });
      }
      return lstat(file, options);
    });
    await renameUnlessTaken(at('a.txt'), at('b.txt'), 'linux');
    assert.deepStrictEqual(listed(), ['b.txt']);
  });

  test('refuses a name another file took after it was looked for, where the drive makes no hard links, rather than renaming over it, but goes ahead where the file there is its own, the link made though the drive said it failed', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    vi.spyOn(fs.promises, 'link').mockImplementationOnce(async (_from, to) => {
      fs.writeFileSync(to, 'b');
      throw Object.assign(new Error('EIO: i/o error, link'), { code: 'EIO' });
    });
    await assert.rejects(renameUnlessTaken(at('a.txt'), at('b.txt'), 'linux'), {
      code: 'EEXIST',
    });
    assert.deepStrictEqual(
      [listed(), fs.readFileSync(at('b.txt'), 'utf8')],
      [['a.txt', 'b.txt'], 'b'],
    );
  });

  test('deletes no file found under the old name after a rename unless it is the one renamed, as another program may have made a new one there, and none where the drive tells no identities of its files', async () => {
    const rename = fs.promises.rename.bind(fs.promises);
    vi.spyOn(fs.promises, 'link').mockRejectedValue(
      Object.assign(new Error('EPERM: not permitted, link'), { code: 'EPERM' }),
    );
    vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
      await rename(from, to);
      fs.writeFileSync(from, 'new');
    });
    fs.writeFileSync(at('a.txt'), 'a');
    await renameUnlessTaken(at('a.txt'), at('b.txt'), 'linux');
    const lstat = fs.promises.lstat.bind(fs.promises);
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (file, options) =>
      Object.assign(await lstat(file, options), { ino: 0n, dev: 1n }),
    );
    fs.writeFileSync(at('c.txt'), 'c');
    await renameUnlessTaken(at('c.txt'), at('d.txt'), 'linux');
    assert.deepStrictEqual(
      ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((name) =>
        fs.readFileSync(at(name), 'utf8'),
      ),
      ['new', 'a', 'new', 'c'],
    );
  });

  test('keeps the file where it was when it cannot leave its old name, as another program holds it open, rather than leaving it under both', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    vi.spyOn(fs.promises, 'unlink').mockRejectedValueOnce(
      Object.assign(new Error('EBUSY: resource busy or locked, unlink'), {
        code: 'EBUSY',
      }),
    );
    await assert.rejects(renameUnlessTaken(at('a.txt'), at('b.txt'), 'linux'), {
      code: 'EBUSY',
    });
    assert.deepStrictEqual(listed(), ['a.txt']);
  });

  test('refuses a case-differing name when file identities are absent and both entries exist in the folder', async () => {
    fs.writeFileSync(at('foo.txt'), 'one');
    const lstat = fs.promises.lstat.bind(fs.promises);
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (file, options) =>
      Object.assign(await lstat(at('foo.txt'), options), { ino: 0n, dev: 1n }),
    );
    const readdir = fs.promises.readdir.bind(fs.promises);
    vi.spyOn(fs.promises, 'readdir').mockImplementation(async (dir, options) =>
      Object.assign(await readdir(dir, options), {
        0: 'foo.txt',
        1: 'Foo.txt',
        length: 2,
      }),
    );
    const rename = vi.spyOn(fs.promises, 'rename');

    await assert.rejects(renameUnlessTaken(at('foo.txt'), at('Foo.txt')), {
      code: 'EEXIST',
    });
    assert.strictEqual(rename.mock.calls.length, 0);
  });

  test('refuses a case-differing hard link that shares an inode with the source', async () => {
    fs.writeFileSync(at('foo.txt'), 'same');
    const lstat = fs.promises.lstat.bind(fs.promises);
    const stats = await lstat(at('foo.txt'), { bigint: true });
    vi.spyOn(fs.promises, 'lstat').mockResolvedValue(stats);
    const readdir = fs.promises.readdir.bind(fs.promises);
    vi.spyOn(fs.promises, 'readdir').mockImplementation(async (dir, options) =>
      Object.assign(await readdir(dir, options), {
        0: 'foo.txt',
        1: 'Foo.txt',
        length: 2,
      }),
    );
    const rename = vi.spyOn(fs.promises, 'rename');

    await assert.rejects(renameUnlessTaken(at('foo.txt'), at('Foo.txt')), {
      code: 'EEXIST',
    });
    assert.strictEqual(rename.mock.calls.length, 0);
  });

  test('refuses overwriting across different parent directories whose names differ only in case', async () => {
    fs.mkdirSync(at('one'));
    fs.writeFileSync(path.join(at('one'), 'a.txt'), 'one');
    const lstat = fs.promises.lstat.bind(fs.promises);
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (file, options) =>
      Object.assign(await lstat(path.join(at('one'), 'a.txt'), options), {
        ino: 0n,
        dev: 1n,
      }),
    );

    await assert.rejects(
      renameUnlessTaken(
        path.join(at('one'), 'a.txt'),
        path.join(at('One'), 'A.txt'),
      ),
      { code: 'EEXIST' },
    );
  });

  test('removes the old case-differing name on a case-sensitive drive when a hard link succeeded before throwing EIO', async () => {
    fs.writeFileSync(at('a.txt'), 'a');
    vi.spyOn(fs.promises, 'link').mockRejectedValueOnce(
      Object.assign(new Error('EIO: i/o error, link'), { code: 'EIO' }),
    );
    const lstat = fs.promises.lstat.bind(fs.promises);
    const stats = await lstat(at('a.txt'), { bigint: true });
    let checked = false;
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (file, options) => {
      if (String(file) === at('A.txt') && !checked) {
        checked = true;
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }
      return String(file) === at('a.txt') || String(file) === at('A.txt')
        ? stats
        : lstat(file, options);
    });
    vi.spyOn(fs.promises, 'rename').mockResolvedValueOnce(undefined);
    const readdir = fs.promises.readdir.bind(fs.promises);
    vi.spyOn(fs.promises, 'readdir').mockImplementation(async (dir, options) =>
      Object.assign(await readdir(dir, options), {
        0: 'a.txt',
        1: 'A.txt',
        length: 2,
      }),
    );
    const unlinked: string[] = [];
    vi.spyOn(fs.promises, 'unlink').mockImplementation(async (file) => {
      unlinked.push(String(file));
    });

    await renameUnlessTaken(at('a.txt'), at('A.txt'), 'linux');

    assert.deepStrictEqual(unlinked, [at('a.txt')]);
  });

  test.skipIf(process.platform !== 'win32')(
    'renames a read-only file on Windows without hard linking or unlinking, preserves read-only mode, and refuses concurrent or missing targets atomically without falling back to rename',
    async () => {
      fs.writeFileSync(at('a.txt'), 'locked');
      fs.chmodSync(at('a.txt'), 0o444);
      const link = vi.spyOn(fs.promises, 'link');
      const unlink = vi.spyOn(fs.promises, 'unlink');

      await renameUnlessTaken(at('a.txt'), at('b.txt'));
      await renameUnlessTaken(at('b.txt'), at('B.txt'));

      assert.strictEqual(link.mock.calls.length, 0);
      assert.strictEqual(unlink.mock.calls.length, 0);
      assert.deepStrictEqual(listed(), ['B.txt']);
      assert.strictEqual(fs.readFileSync(at('B.txt'), 'utf8'), 'locked');
      assert.strictEqual(fs.statSync(at('B.txt')).mode & 0o200, 0);

      fs.writeFileSync(at('taken.txt'), 'theirs');
      const lstat = fs.promises.lstat.bind(fs.promises);
      vi.spyOn(fs.promises, 'lstat').mockImplementation((file, options) =>
        String(file) === at('taken.txt')
          ? Promise.reject(
              Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
            )
          : lstat(file, options),
      );
      const rename = vi.spyOn(fs.promises, 'rename');
      await assert.rejects(renameUnlessTaken(at('B.txt'), at('taken.txt')), {
        code: 'EEXIST',
      });
      await assert.rejects(
        renameUnlessTaken(at('B.txt'), path.join(at('missing'), 'c.txt')),
        { code: 'ENOENT' },
      );
      assert.strictEqual(rename.mock.calls.length, 0);
      assert.strictEqual(fs.readFileSync(at('taken.txt'), 'utf8'), 'theirs');
    },
  );

  test.skipIf(process.platform !== 'win32')(
    'rejects with EBUSY when renaming a file held exclusively open on Windows, without calling fs.promises.rename',
    async () => {
      fs.writeFileSync(at('a.txt'), 'held');
      const rename = vi.spyOn(fs.promises, 'rename');
      const release = holdAlone(at('a.txt'));
      try {
        await assert.rejects(renameUnlessTaken(at('a.txt'), at('b.txt')), {
          code: 'EBUSY',
        });
      } finally {
        release();
      }
      assert.strictEqual(rename.mock.calls.length, 0);
      assert.deepStrictEqual(listed(), ['a.txt']);
    },
  );
});
