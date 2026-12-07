import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { ArchiveImages } from '../../../../../tools/commander/main/archiveImages';
import { itemsAt } from '../../../../../tools/commander/main/archiveFiles';
import { maxImageSize } from '../../../../../lib/shared/images';
import {
  ArchiveTree,
  entryParts,
} from '../../../../../tools/commander/main/archiveTree';
import type {
  ArchiveAccess,
  OpenedArchive,
} from '../../../../../tools/commander/main/archives';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const refused = () => Promise.reject(new Error('Nothing is done here.'));

suite('Images of an archive', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('archive-images');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('reads an image from where 7-Zip took it out, leaving out the .. of its name, rather than a file outside the folder it was taken into', async () => {
    const work = path.join(folder, 'deep', 'work');
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(path.join(folder, 'mine.png'), 'a file of the user');
    const archives: ArchiveAccess = {
      open: refused,
      openInside: refused,
      usePassword: () => undefined,
      hasPassword: () => false,
      unchangeable: () => undefined,
      pack: refused,
      rename: refused,
      addFolder: refused,
      addItems: refused,
      remove: refused,
      test: refused,
      within: () => undefined,
      fileHolding: () => Promise.resolve(undefined),
      extract: (_archive, paths) => {
        for (const each of paths) {
          const taken = path.join(work, ...entryParts(each));
          fs.mkdirSync(path.dirname(taken), { recursive: true });
          fs.writeFileSync(taken, `the ${each} of the archive`);
        }
        return Promise.resolve({ kind: 'extracted', folder: work });
      },
    };
    const archive: OpenedArchive = {
      file: path.join(folder, 'a.zip'),
      version: '1',
      source: path.join(folder, 'a.zip'),
      tree: new ArchiveTree([], 'linux'),
    };
    const images = new ArchiveImages(archives);

    const read = await images.read(archive, '../../mine.png');

    assert.strictEqual(read?.toString(), 'the ../../mine.png of the archive');
  });

  test('splits backslashes, rejects drive prefixes, symlinks, symlinked directories, and oversized files in archive images and itemsAt', async () => {
    assert.deepStrictEqual(entryParts('..\\..\\a\\b.png'), ['a', 'b.png']);
    assert.deepStrictEqual(entryParts('C:\\Windows\\win.png'), [
      'Windows',
      'win.png',
    ]);
    assert.deepStrictEqual(entryParts('a:b.txt'), ['a:b.txt']);
    assert.deepStrictEqual(entryParts('docs/c:d.txt'), ['docs', 'c:d.txt']);
    assert.deepStrictEqual(entryParts('C:'), []);

    const work = path.join(folder, 'extract');
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(path.join(work, 'ok.png'), 'valid');
    fs.writeFileSync(path.join(work, 'pic.png'), 'real');
    const secret = path.join(folder, 'secret.png');
    fs.writeFileSync(secret, 'outside secret');
    const big = path.join(work, 'huge.png');
    const fd = fs.openSync(big, 'w');
    fs.ftruncateSync(fd, maxImageSize + 1);
    fs.closeSync(fd);

    const linkedDir = path.join(work, 'escape');
    const outsideDir = path.join(folder, 'outside-dir');
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(path.join(outsideDir, 'pic.png'), 'escaped');
    fs.symlinkSync(outsideDir, linkedDir, 'junction');
    let madeFileLink = false;
    try {
      fs.symlinkSync(secret, path.join(work, 'link.png'));
      madeFileLink = true;
    } catch {}

    const archives: ArchiveAccess = {
      open: refused,
      openInside: refused,
      usePassword: () => undefined,
      hasPassword: () => false,
      unchangeable: () => undefined,
      pack: refused,
      rename: refused,
      addFolder: refused,
      addItems: refused,
      remove: refused,
      test: refused,
      within: () => undefined,
      fileHolding: () => Promise.resolve(undefined),
      extract: () => Promise.resolve({ kind: 'extracted', folder: work }),
    };
    const archive: OpenedArchive = {
      file: path.join(folder, 'a.zip'),
      version: '1',
      source: path.join(folder, 'a.zip'),
      tree: new ArchiveTree([], 'win32'),
    };
    const images = new ArchiveImages(archives);

    const [ok, huge, escaped, driveColon, linked] = await Promise.all([
      images.read(archive, 'ok.png'),
      images.read(archive, 'huge.png'),
      images.read(archive, 'escape/pic.png'),
      images.read(archive, 'C:pic.png'),
      madeFileLink
        ? images.read(archive, 'link.png')
        : Promise.resolve(undefined),
    ]);
    assert.strictEqual(ok?.toString(), 'valid');
    assert.strictEqual(huge, undefined);
    assert.strictEqual(escaped, undefined);
    if (process.platform === 'win32') {
      assert.strictEqual(driveColon, undefined);
    }
    assert.strictEqual(linked, undefined);

    const deep = path.join(folder, 'items-work');
    fs.mkdirSync(deep, { recursive: true });
    fs.symlinkSync(outsideDir, path.join(deep, 'sub'), 'junction');
    assert.deepStrictEqual(await itemsAt(deep, 1), []);
  });
});
