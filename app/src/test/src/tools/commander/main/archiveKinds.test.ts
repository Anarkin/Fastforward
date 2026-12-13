import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  arrivingFromDisk,
  otherKindIn,
} from '../../../../../tools/commander/main/archiveKinds';
import { ArchiveTree } from '../../../../../tools/commander/main/archiveTree';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { archiveItem } from './fakeArchives';

suite('Kinds of what is put into an archive', () => {
  test('finds the first file that would stand where a folder is, or a folder where a file is, at any depth, and nothing where the two only add to each other or a link to a folder was packed as the folder', async () => {
    const folder = tempFolder('archive-kinds');
    try {
      fs.mkdirSync(path.join(folder, 'docs', 'deep', 'x'), { recursive: true });
      fs.writeFileSync(path.join(folder, 'docs', 'deep', 'y'), 'y');
      fs.mkdirSync(path.join(folder, 'shared'));
      fs.symlinkSync(
        path.join(folder, 'shared'),
        path.join(folder, 'docs', 'linked'),
        'junction',
      );
      const arriving = await arrivingFromDisk([
        path.join(folder, 'docs'),
        path.join(folder, 'gone'),
      ]);
      assert.deepStrictEqual(
        arriving.map(({ name, folder: isFolder }) => [name, isFolder]),
        [['docs', true]],
      );
      const inside = (...items: readonly string[]) =>
        otherKindIn(
          new ArchiveTree(items.map(archiveItem), 'win32'),
          ['in'],
          arriving,
          'win32',
        );
      assert.deepStrictEqual(await inside('in/docs/deep/x'), {
        item: 'docs/deep/x',
        folderThere: false,
      });
      assert.deepStrictEqual(await inside('in/Docs/deep/y/z.txt'), {
        item: 'Docs/deep/y',
        folderThere: true,
      });
      assert.strictEqual(
        await inside('in/docs/deep/y', 'in/docs/deep/x/z.txt', 'docs/deep/x'),
        undefined,
      );
      assert.strictEqual(await inside('in/docs/linked/lib.txt'), undefined);
      assert.deepStrictEqual(
        await arrivingFromDisk([path.join(folder, 'docs', 'linked')]),
        [],
      );
    } finally {
      removeFolder(folder);
    }
  });
});
