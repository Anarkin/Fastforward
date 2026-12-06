import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { LineCounts } from '../../../../../tools/git/main/lineCounts';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Lines of untracked files', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('line-counts');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeFolder(folder);
  });

  test('counts the lines of a file again only once it changes on disk, as each refresh would read every one whole', async () => {
    const file = path.join(folder, 'new.txt');
    fs.writeFileSync(file, 'one\n');
    const counted: string[] = [];
    const counts = new LineCounts(10, (counting) => {
      counted.push(counting);
      return Promise.resolve(
        fs.readFileSync(counting, 'utf8').split('\n').length - 1,
      );
    });
    assert.strictEqual(await counts.of(file), 1);
    assert.strictEqual(await counts.of(file), 1);
    fs.writeFileSync(file, 'one\ntwo\n');
    assert.strictEqual(await counts.of(file), 2);
    assert.deepStrictEqual(counted, [file, file]);
  });

  test('counts the lines of a file again when its 64-bit inode changes by one above 2^53, where float64 loses precision', async () => {
    const file = path.join(folder, 'new.txt');
    fs.writeFileSync(file, 'aa\n');
    let ino = 17_451_448_559_236_875n;
    const lstat = fs.promises.lstat.bind(fs.promises);
    vi.spyOn(fs.promises, 'lstat').mockImplementation(async (target, options) =>
      Object.assign(
        await lstat(target, options),
        options?.bigint
          ? { ino, mtimeNs: 1_000_000_000n, ctimeNs: 1_000_000_000n }
          : { ino: Number(ino), mtimeMs: 1_000, ctimeMs: 1_000 },
      ),
    );
    const counted: string[] = [];
    const counts = new LineCounts(10, (counting) => {
      counted.push(counting);
      return Promise.resolve(
        fs.readFileSync(counting, 'utf8').split('\n').length - 1,
      );
    });
    assert.strictEqual(await counts.of(file), 1);
    fs.writeFileSync(file, 'a\n\n');
    ino = 17_451_448_559_236_876n;
    assert.strictEqual(await counts.of(file), 2);
    assert.deepStrictEqual(counted, [file, file]);
  });
});
