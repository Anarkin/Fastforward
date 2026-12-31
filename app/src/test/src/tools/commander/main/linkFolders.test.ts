import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { linkFolderTest } from '../../../../../tools/commander/main/linkFolders';
import { junctionByVolumeName } from '../../../../helpers/links';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let folder: string;

beforeEach(() => {
  folder = tempFolder('link-folders');
});

afterEach(() => {
  vi.restoreAllMocks();
  removeFolder(folder);
});

suite('Folders that lead elsewhere', () => {
  test.skipIf(process.platform !== 'win32')(
    'takes a junction by the name of a volume for a link, which Node takes for a plain folder, but neither a plain folder nor one the listing marks as a reparse point that leads to itself, as a folder of OneDrive kept online only',
    async () => {
      const linkFolder = linkFolderTest('win32');
      const plain = path.join(folder, 'plain');
      fs.mkdirSync(plain);
      const mounted = path.join(folder, 'mounted');
      junctionByVolumeName(plain, mounted);

      assert.deepStrictEqual(
        [
          await linkFolder(mounted),
          await linkFolder(path.join(folder, 'MOUNTED')),
          await linkFolder(plain),
          await linkFolder(plain, true),
        ],
        [true, true, false, false],
      );
    },
  );

  test('detects mounted filesystems outside Windows by comparing device identity against the parent folder', async () => {
    const linkFolder = linkFolderTest('linux');
    const plain = path.join(folder, 'plain');
    const mounted = path.join(folder, 'mounted');
    fs.mkdirSync(plain);
    fs.mkdirSync(mounted);
    assert.strictEqual(await linkFolder(plain, true), false);

    const lstat = fs.promises.lstat.bind(fs.promises);
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (file, options) => {
      const stats = await lstat(file, options);
      return String(file) === mounted
        ? Object.assign(stats, {
            dev: typeof stats.dev === 'bigint' ? stats.dev + 1n : stats.dev + 1,
          })
        : stats;
    });

    assert.deepStrictEqual(
      [
        await linkFolder(mounted),
        await linkFolder(plain),
        await linkFolder(path.parse(folder).root),
      ],
      [true, false, false],
    );

    vi.restoreAllMocks();
    const stat = fs.promises.stat.bind(fs.promises);
    const parentLink = path.join(folder, 'parent');
    const child = path.join(parentLink, 'child');
    fs.mkdirSync(child, { recursive: true });
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (file, options) => {
      const stats = await lstat(file, options);
      return String(file) === parentLink
        ? Object.assign(stats, {
            dev: typeof stats.dev === 'bigint' ? stats.dev + 1n : stats.dev + 1,
          })
        : stats;
    });
    vi.spyOn(fs.promises, 'stat').mockImplementation((file, options) =>
      stat(file, options),
    );
    assert.strictEqual(await linkFolder(child), false);
  });
});
