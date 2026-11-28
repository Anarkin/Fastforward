import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { run, write } from './transferFixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let folder: string;
let source: string;
let target: string;

beforeEach(() => {
  folder = tempFolder('transfer-taken');
  source = path.join(folder, 'source');
  target = path.join(folder, 'target');
  fs.mkdirSync(source);
  fs.mkdirSync(target);
});

afterEach(() => {
  vi.restoreAllMocks();
  removeFolder(folder);
});

suite('Transfer to a name taken meanwhile', () => {
  test('keeps a file another program makes at the target right after each look for it, by copying and by moving on the same drive, rather than replacing it unasked', async () => {
    for (const move of [false, true]) {
      write(path.join(source, 'a.txt'), 'mine');
      const there = path.join(target, 'a.txt');
      fs.rmSync(there, { force: true });
      const lstat = fs.promises.lstat.bind(fs.promises);
      vi.spyOn(fs.promises, 'lstat').mockImplementation((file, options) => {
        if (
          typeof file === 'string' &&
          path.resolve(file) === path.resolve(there)
        ) {
          if (!fs.existsSync(there)) {
            fs.writeFileSync(there, 'theirs');
          }
          return Promise.reject(
            Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
          );
        }
        return lstat(file, options);
      });

      const done = await run({
        sources: [path.join(source, 'a.txt')],
        target,
        move,
      });

      vi.restoreAllMocks();
      assert.strictEqual(done.failures.length, 1, `move: ${move}`);
      assert.strictEqual(fs.readFileSync(there, 'utf8'), 'theirs');
      assert.strictEqual(
        fs.readFileSync(path.join(source, 'a.txt'), 'utf8'),
        'mine',
      );
      assert.deepStrictEqual(fs.readdirSync(target), ['a.txt']);
    }
  });
});
