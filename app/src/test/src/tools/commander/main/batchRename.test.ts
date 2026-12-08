import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  executeBatchRename,
  invertedPairs,
} from '../../../../../tools/commander/main/batchRename';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('executeBatchRename', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('batch-rename');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('handles chains, swaps, case-only renames, and full Undo cleanly', async () => {
    fs.writeFileSync(path.join(folder, '1.txt'), 'one');
    fs.writeFileSync(path.join(folder, '2.txt'), 'two');
    fs.writeFileSync(path.join(folder, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(folder, 'b.txt'), 'beta');
    fs.writeFileSync(path.join(folder, 'Photo.JPG'), 'pic');

    const result = await executeBatchRename(folder, [
      { from: '1.txt', to: '2.txt' },
      { from: '2.txt', to: '3.txt' },
      { from: 'a.txt', to: 'b.txt' },
      { from: 'b.txt', to: 'a.txt' },
      { from: 'Photo.JPG', to: 'photo.jpg' },
    ]);
    assert.deepStrictEqual(result.failed, []);
    assert.strictEqual(result.completed.length, 5);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '2.txt'), 'utf8'),
      'one',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '3.txt'), 'utf8'),
      'two',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'b.txt'), 'utf8'),
      'alpha',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'a.txt'), 'utf8'),
      'beta',
    );
    assert.ok(fs.readdirSync(folder).includes('photo.jpg'));

    const undone = await executeBatchRename(
      folder,
      invertedPairs(result.completed),
    );
    assert.deepStrictEqual(undone.failed, []);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '1.txt'), 'utf8'),
      'one',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '2.txt'), 'utf8'),
      'two',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'a.txt'), 'utf8'),
      'alpha',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'b.txt'), 'utf8'),
      'beta',
    );
    assert.ok(fs.readdirSync(folder).includes('Photo.JPG'));
  });

  test('renames children before parent folders and undoes shallowest first cleanly', async () => {
    const sub = path.join(folder, 'old');
    fs.mkdirSync(sub);
    fs.writeFileSync(path.join(sub, 'item.txt'), 'data');

    const result = await executeBatchRename(
      folder,
      [
        { from: 'old', to: 'renamed' },
        {
          from: path.join('old', 'item.txt'),
          to: path.join('old', 'child.txt'),
        },
      ],
      { order: 'deepestFirst' },
    );
    assert.deepStrictEqual(result.failed, []);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'renamed', 'child.txt'), 'utf8'),
      'data',
    );

    const undone = await executeBatchRename(
      folder,
      invertedPairs(result.completed),
      { order: 'shallowestFirst' },
    );
    assert.deepStrictEqual(undone.failed, []);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'old', 'item.txt'), 'utf8'),
      'data',
    );
    assert.strictEqual(fs.existsSync(path.join(folder, 'renamed')), false);
  });

  test('unwinds chain and cycle rollbacks cleanly without stranding staging files when a commit fails', async () => {
    fs.writeFileSync(path.join(folder, '1.txt'), 'one');
    fs.writeFileSync(path.join(folder, '2.txt'), 'two');
    fs.writeFileSync(path.join(folder, '3.txt'), 'three');
    fs.writeFileSync(path.join(folder, '4.txt'), 'existing');

    const chainResult = await executeBatchRename(folder, [
      { from: '1.txt', to: '2.txt' },
      { from: '2.txt', to: '3.txt' },
      { from: '3.txt', to: '4.txt' },
    ]);

    assert.strictEqual(chainResult.completed.length, 0);
    assert.strictEqual(chainResult.failed.length, 3);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '1.txt'), 'utf8'),
      'one',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '2.txt'), 'utf8'),
      'two',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '3.txt'), 'utf8'),
      'three',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '4.txt'), 'utf8'),
      'existing',
    );

    fs.writeFileSync(path.join(folder, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(folder, 'b.txt'), 'beta');
    fs.writeFileSync(path.join(folder, 'c.txt'), 'gamma');

    const cycleResult = await executeBatchRename(
      folder,
      [
        { from: 'a.txt', to: 'b.txt' },
        { from: 'b.txt', to: 'c.txt' },
        { from: 'c.txt', to: 'a.txt' },
      ],
      {
        rename: async (from, to) => {
          if (
            path.basename(from).endsWith('-a.txt') &&
            path.basename(to) === 'b.txt'
          ) {
            throw new Error('blocked destination');
          }
          await fs.promises.rename(from, to);
        },
      },
    );

    assert.strictEqual(cycleResult.completed.length, 0);
    assert.strictEqual(cycleResult.failed.length, 3);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'a.txt'), 'utf8'),
      'alpha',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'b.txt'), 'utf8'),
      'beta',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'c.txt'), 'utf8'),
      'gamma',
    );
    assert.deepStrictEqual(
      fs.readdirSync(folder).filter((name) => name.includes('.rename-stage-')),
      [],
    );
  });
});
