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
});
